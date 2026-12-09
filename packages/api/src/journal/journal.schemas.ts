import { z } from 'zod';

/**
 * Request/response contracts for the learning journal API (`/workspaces/:workspaceId/journal`).
 * Entries are personal (only the author sees them) and there is at most one per person per day,
 * so an entry is addressed by its date.
 */

/** A calendar day, `YYYY-MM-DD`, in the author's time zone. */
export const journalDateSchema = z.iso.date({ error: 'Use a date like 2026-12-09.' });

const sectionSchema = z.string().max(20_000).default('');

/** The whole entry, as the editor holds it. Fields left out are saved as empty. */
export const saveJournalEntrySchema = z.object({
  title: z.string().trim().max(500).default(''),
  learned: sectionSchema,
  challenges: sectionSchema,
  reflection: sectionSchema,
});
export type SaveJournalEntryRequest = z.input<typeof saveJournalEntrySchema>;

export const listJournalQuerySchema = z
  .object({
    /** Inclusive range, e.g. the seven days of the week strip. */
    from: journalDateSchema.optional(),
    to: journalDateSchema.optional(),
    /** `nextBefore` from the previous page: entries strictly before this date. */
    before: journalDateSchema.optional(),
    limit: z.coerce.number().int().min(1).max(100).default(31),
  })
  .refine((query) => !query.from || !query.to || query.from <= query.to, {
    error: '`from` must not be after `to`.',
    path: ['from'],
  });
export type ListJournalQuery = z.input<typeof listJournalQuerySchema>;

export type JournalEntry = {
  id: string;
  /** `YYYY-MM-DD`. */
  date: string;
  title: string;
  learned: string;
  challenges: string;
  reflection: string;
  createdAt: string;
  updatedAt: string;
};

export type JournalEntryList = {
  /** Newest day first. */
  items: JournalEntry[];
  /** Pass as `before` to get older entries; null when there are no more. */
  nextBefore: string | null;
};
