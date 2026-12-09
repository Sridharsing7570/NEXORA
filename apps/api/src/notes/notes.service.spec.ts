import { BadRequestException, NotFoundException } from '@nestjs/common';
import { createNoteSchema, listNotesQuerySchema, updateNoteSchema } from '@repo/api';

import type { Database } from '../db';
import {
  blockChanged,
  decodeCursor,
  encodeCursor,
  NotesService,
  sameContent,
} from './notes.service';

const WORKSPACE = '0193a4b2-0000-7000-8000-000000000001';
const NOTE = '0193a4b2-0000-7000-8000-000000000002';
const scope = { userId: '0193a4b2-0000-7000-8000-000000000003', workspaceId: WORKSPACE };

describe('notes request schemas', () => {
  it('applies defaults when creating an empty note', () => {
    expect(createNoteSchema.parse({})).toEqual({ title: '', blocks: [] });
  });

  it('defaults block content and trims the title', () => {
    const parsed = createNoteSchema.parse({
      title: '  Ideas  ',
      blocks: [{ type: 'divider' }],
    });
    expect(parsed.title).toBe('Ideas');
    expect(parsed.blocks).toEqual([{ type: 'divider', content: {} }]);
  });

  it('rejects unknown content keys, bad block types and duplicate ids', () => {
    expect(
      createNoteSchema.safeParse({ blocks: [{ type: 'paragraph', content: { html: '<b>' } }] })
        .success,
    ).toBe(false);
    expect(createNoteSchema.safeParse({ blocks: [{ type: 'table' }] }).success).toBe(false);
    expect(
      createNoteSchema.safeParse({
        blocks: [
          { id: NOTE, type: 'paragraph' },
          { id: NOTE, type: 'paragraph' },
        ],
      }).success,
    ).toBe(false);
  });

  it('only accepts http(s) links', () => {
    const link = (url: string) =>
      createNoteSchema.safeParse({ blocks: [{ type: 'link', content: { url } }] }).success;
    expect(link('https://example.com')).toBe(true);
    expect(link('javascript:alert(1)')).toBe(false);
  });

  it('refuses an empty update', () => {
    expect(updateNoteSchema.safeParse({}).success).toBe(false);
    expect(updateNoteSchema.safeParse({ favorite: false }).success).toBe(true);
  });

  it('coerces and bounds the list query', () => {
    expect(listNotesQuerySchema.parse({ limit: '20' })).toEqual({ view: 'active', limit: 20 });
    expect(listNotesQuerySchema.safeParse({ limit: '500' }).success).toBe(false);
    expect(listNotesQuerySchema.safeParse({ view: 'everything' }).success).toBe(false);
  });
});

describe('block change detection', () => {
  const stored = { type: 'todo' as const, content: { text: 'Buy milk', checked: false }, position: 'a0' };

  it('ignores key order and undefined keys', () => {
    expect(sameContent({ checked: false, text: 'Buy milk' }, { text: 'Buy milk', checked: false })).toBe(true);
    expect(sameContent({ text: 'x' }, { text: 'x', language: undefined })).toBe(true);
  });

  it('detects changes to content, type and position', () => {
    const same = { type: 'todo' as const, content: { checked: false, text: 'Buy milk' } };
    expect(blockChanged(stored, same, 'a0')).toBe(false);
    expect(blockChanged(stored, { ...same, content: { text: 'Buy milk', checked: true } }, 'a0')).toBe(true);
    expect(blockChanged(stored, { ...same, type: 'paragraph' }, 'a0')).toBe(true);
    expect(blockChanged(stored, same, 'a1')).toBe(true);
  });
});

describe('list cursors', () => {
  it('round-trips a full-precision timestamp', () => {
    const cursor = { updatedAt: '2026-12-09 14:02:11.123456+00', id: NOTE };
    expect(decodeCursor(encodeCursor(cursor))).toEqual(cursor);
  });

  it('rejects tampered cursors', () => {
    const bad = (raw: string) => () => decodeCursor(Buffer.from(raw).toString('base64url'));
    expect(bad('not-a-date|' + NOTE)).toThrow(BadRequestException);
    expect(bad('2026-12-09|not-a-uuid')).toThrow(BadRequestException);
    expect(bad(`2026-12-09|${NOTE}|extra`)).toThrow(BadRequestException);
    expect(() => decodeCursor('%%%')).toThrow(BadRequestException);
  });
});

describe('NotesService workspace access', () => {
  /** A database whose membership lookup finds nothing; any other use fails the test. */
  function nonMemberDb() {
    const limit = jest.fn().mockResolvedValue([]);
    const chain = { from: () => chain, where: () => chain, limit };
    const transaction = jest.fn();
    const db = { select: jest.fn(() => chain), transaction } as unknown as Database;
    return { db, transaction };
  }

  it.each([
    ['list', (s: NotesService) => s.list(scope, { view: 'active', limit: 50 })],
    ['get', (s: NotesService) => s.get(scope, NOTE)],
    ['create', (s: NotesService) => s.create(scope, { title: '', blocks: [] })],
    ['update', (s: NotesService) => s.update(scope, NOTE, { title: 'x' })],
    ['trash', (s: NotesService) => s.trash(scope, NOTE)],
    ['restore', (s: NotesService) => s.restore(scope, NOTE)],
    ['deletePermanently', (s: NotesService) => s.deletePermanently(scope, NOTE)],
  ])('%s: 404s for a workspace the user is not a member of', async (_name, call) => {
    const { db, transaction } = nonMemberDb();
    await expect(call(new NotesService(db))).rejects.toThrow(NotFoundException);
    expect(transaction).not.toHaveBeenCalled();
  });
});
