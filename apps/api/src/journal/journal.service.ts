import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  JournalEntry,
  JournalEntryList,
  listJournalQuerySchema,
  saveJournalEntrySchema,
} from '@repo/api';
import { and, desc, eq, gte, lt, lte, sql } from 'drizzle-orm';
import type { z } from 'zod';

import {
  assertWorkspaceMember,
  type WorkspaceScope,
} from '../common/workspace-access';
import { DB, type Database, type DbExecutor } from '../db';
import { journalEntries, searchDocuments } from '../db/schema';

/** Requests after Zod parsing (defaults applied). */
export type ParsedSaveJournalEntry = z.output<typeof saveJournalEntrySchema>;
export type ParsedListJournalQuery = z.output<typeof listJournalQuerySchema>;

type JournalRow = typeof journalEntries.$inferSelect;

/**
 * Every query filters by workspace *and* author: entries are personal even in a team workspace.
 */
@Injectable()
export class JournalService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async list(
    scope: WorkspaceScope,
    query: ParsedListJournalQuery,
  ): Promise<JournalEntryList> {
    await assertWorkspaceMember(this.db, scope);

    const rows = await this.db
      .select()
      .from(journalEntries)
      .where(
        and(
          ownedBy(scope),
          query.from ? gte(journalEntries.entryDate, query.from) : undefined,
          query.to ? lte(journalEntries.entryDate, query.to) : undefined,
          query.before ? lt(journalEntries.entryDate, query.before) : undefined,
        ),
      )
      // One entry per day per author, so the date alone is a stable keyset.
      .orderBy(desc(journalEntries.entryDate))
      .limit(query.limit + 1);

    const hasMore = rows.length > query.limit;
    const items = (hasMore ? rows.slice(0, query.limit) : rows).map(toEntry);
    return {
      items,
      nextBefore: hasMore ? (items.at(-1)?.date ?? null) : null,
    };
  }

  async get(scope: WorkspaceScope, date: string): Promise<JournalEntry> {
    await assertWorkspaceMember(this.db, scope);
    const [row] = await this.db
      .select()
      .from(journalEntries)
      .where(and(ownedBy(scope), eq(journalEntries.entryDate, date)))
      .limit(1);
    if (!row) {
      throw new NotFoundException('No journal entry for this day.');
    }
    return toEntry(row);
  }

  /** Creates the day's entry or replaces its content. Safe to repeat (autosave). */
  async save(
    scope: WorkspaceScope,
    date: string,
    input: ParsedSaveJournalEntry,
  ): Promise<JournalEntry> {
    await assertWorkspaceMember(this.db, scope);

    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(journalEntries)
        .values({
          workspaceId: scope.workspaceId,
          userId: scope.userId,
          entryDate: date,
          ...input,
        })
        .onConflictDoUpdate({
          // The journal_entries_one_per_day unique constraint.
          target: [
            journalEntries.workspaceId,
            journalEntries.userId,
            journalEntries.entryDate,
          ],
          set: { ...input, updatedAt: sql`now()` },
        })
        .returning();
      if (!row) {
        throw new Error('Journal upsert returned no row');
      }

      await syncSearchDocument(tx, row);
      return toEntry(row);
    });
  }

  async remove(scope: WorkspaceScope, date: string): Promise<void> {
    await assertWorkspaceMember(this.db, scope);

    await this.db.transaction(async (tx) => {
      const [row] = await tx
        .delete(journalEntries)
        .where(and(ownedBy(scope), eq(journalEntries.entryDate, date)))
        .returning({ id: journalEntries.id });
      if (!row) {
        throw new NotFoundException('No journal entry for this day.');
      }
      // search_documents has no foreign key to the entry; tags go through ON DELETE CASCADE.
      await tx
        .delete(searchDocuments)
        .where(
          and(
            eq(searchDocuments.entityType, 'journal_entry'),
            eq(searchDocuments.entityId, row.id),
          ),
        );
    });
  }
}

function ownedBy(scope: WorkspaceScope) {
  return and(
    eq(journalEntries.workspaceId, scope.workspaceId),
    eq(journalEntries.userId, scope.userId),
  );
}

/** Writes the entry's search row in the caller's transaction. */
async function syncSearchDocument(
  tx: DbExecutor,
  entry: JournalRow,
): Promise<void> {
  await tx.execute(sql`
    insert into search_documents (workspace_id, entity_type, entity_id, title, body, tag_ids)
    values (
      ${entry.workspaceId},
      'journal_entry',
      ${entry.id},
      ${entry.title},
      ${journalSearchBody(entry)},
      coalesce(
        (select array_agg(jt.tag_id) from journal_entry_tags jt where jt.journal_entry_id = ${entry.id}),
        '{}'
      )
    )
    on conflict (entity_type, entity_id) do update set
      title = excluded.title,
      body = excluded.body,
      tag_ids = excluded.tag_ids,
      updated_at = now()
  `);
}

/** The searchable text of an entry: its non-empty sections, one per line. */
export function journalSearchBody(
  entry: Pick<JournalRow, 'learned' | 'challenges' | 'reflection'>,
): string {
  return [entry.learned, entry.challenges, entry.reflection]
    .map((section) => section.trim())
    .filter(Boolean)
    .join('\n');
}

export function toEntry(row: JournalRow): JournalEntry {
  return {
    id: row.id,
    date: row.entryDate,
    title: row.title,
    learned: row.learned,
    challenges: row.challenges,
    reflection: row.reflection,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
