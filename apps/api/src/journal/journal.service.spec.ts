import { NotFoundException } from '@nestjs/common';
import {
  journalDateSchema,
  listJournalQuerySchema,
  saveJournalEntrySchema,
} from '@repo/api';

import type { Database } from '../db';
import { journalSearchBody, JournalService, toEntry } from './journal.service';

const scope = {
  userId: '0193a4b2-0000-7000-8000-000000000003',
  workspaceId: '0193a4b2-0000-7000-8000-000000000001',
};

describe('journal request schemas', () => {
  it('accepts real calendar days only', () => {
    expect(journalDateSchema.safeParse('2026-12-09').success).toBe(true);
    expect(journalDateSchema.safeParse('2028-02-29').success).toBe(true);
    expect(journalDateSchema.safeParse('2026-02-30').success).toBe(false);
    expect(journalDateSchema.safeParse('2026-13-01').success).toBe(false);
    expect(journalDateSchema.safeParse('09-12-2026').success).toBe(false);
    expect(journalDateSchema.safeParse('2026-12-09T10:00:00Z').success).toBe(false);
  });

  it('saves omitted sections as empty and trims the title', () => {
    expect(saveJournalEntrySchema.parse({ title: '  Raft  ', learned: 'Terms' })).toEqual({
      title: 'Raft',
      learned: 'Terms',
      challenges: '',
      reflection: '',
    });
  });

  it('bounds the list query and rejects reversed ranges', () => {
    expect(listJournalQuerySchema.parse({})).toEqual({ limit: 31 });
    expect(
      listJournalQuerySchema.parse({ from: '2026-12-03', to: '2026-12-09', limit: '7' }),
    ).toEqual({ from: '2026-12-03', to: '2026-12-09', limit: 7 });
    expect(listJournalQuerySchema.safeParse({ from: '2026-12-09', to: '2026-12-03' }).success).toBe(false);
    expect(listJournalQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
  });
});

describe('journal mapping', () => {
  it('indexes only non-empty sections for search', () => {
    expect(journalSearchBody({ learned: ' Votes ', challenges: '', reflection: 'Calm' })).toBe(
      'Votes\nCalm',
    );
    expect(journalSearchBody({ learned: '', challenges: ' ', reflection: '' })).toBe('');
  });

  it('exposes the entry date as given by the database', () => {
    const at = new Date('2026-12-09T08:00:00Z');
    expect(
      toEntry({
        id: 'id',
        workspaceId: scope.workspaceId,
        userId: scope.userId,
        entryDate: '2026-12-09',
        title: 't',
        learned: 'l',
        challenges: 'c',
        reflection: 'r',
        createdAt: at,
        updatedAt: at,
      }),
    ).toEqual({
      id: 'id',
      date: '2026-12-09',
      title: 't',
      learned: 'l',
      challenges: 'c',
      reflection: 'r',
      createdAt: at.toISOString(),
      updatedAt: at.toISOString(),
    });
  });
});

describe('JournalService workspace access', () => {
  function nonMemberDb() {
    const limit = jest.fn().mockResolvedValue([]);
    const chain = { from: () => chain, where: () => chain, limit };
    const transaction = jest.fn();
    const db = { select: jest.fn(() => chain), transaction } as unknown as Database;
    return { db, transaction };
  }

  it.each([
    ['list', (s: JournalService) => s.list(scope, { limit: 31 })],
    ['get', (s: JournalService) => s.get(scope, '2026-12-09')],
    [
      'save',
      (s: JournalService) =>
        s.save(scope, '2026-12-09', { title: '', learned: '', challenges: '', reflection: '' }),
    ],
    ['remove', (s: JournalService) => s.remove(scope, '2026-12-09')],
  ])('%s: 404s for a workspace the user is not a member of', async (_name, call) => {
    const { db, transaction } = nonMemberDb();
    await expect(call(new JournalService(db))).rejects.toThrow(NotFoundException);
    expect(transaction).not.toHaveBeenCalled();
  });
});
