import { z } from 'zod';

/**
 * Request/response contracts for the notes API (`/workspaces/:workspaceId/notes`), shared by the
 * API (validation) and clients (typing). A note is a page made of an ordered list of blocks.
 */

export const blockTypes = [
  'paragraph',
  'heading1',
  'heading2',
  'heading3',
  'bulleted_list',
  'numbered_list',
  'todo',
  'quote',
  'code',
  'divider',
  'image',
  'link',
] as const;
export const blockTypeSchema = z.enum(blockTypes);
export type BlockType = z.infer<typeof blockTypeSchema>;

/** Type-specific payload of a block. Unknown keys are rejected so stored JSON stays predictable. */
export const blockContentSchema = z.strictObject({
  text: z.string().max(20_000).optional(),
  /** `todo` blocks. */
  checked: z.boolean().optional(),
  /** `code` blocks. */
  language: z.string().trim().max(40).optional(),
  /** `link` and `image` blocks. */
  url: z.url({ protocol: /^https?$/ }).max(2048).optional(),
});
export type BlockContent = z.infer<typeof blockContentSchema>;

export const blockInputSchema = z.object({
  /**
   * Id of an existing block to keep, or a new client-generated UUID. Omit to let the server
   * create one. Blocks of the note that are not in the list are deleted.
   */
  id: z.uuid().optional(),
  type: blockTypeSchema,
  content: blockContentSchema.default({}),
});
export type BlockInput = z.input<typeof blockInputSchema>;

/** The full, ordered block list of a note. Order in the array is the order on the page. */
const blockListSchema = z
  .array(blockInputSchema)
  .max(2000)
  .refine(
    (list) => {
      const ids = list.flatMap((block) => (block.id ? [block.id] : []));
      return new Set(ids).size === ids.length;
    },
    { error: 'Block ids must be unique.' },
  );

const titleSchema = z.string().trim().max(500);
/** An emoji or short icon name. */
const iconSchema = z.string().trim().min(1).max(32).nullable();

export const createNoteSchema = z.object({
  title: titleSchema.default(''),
  icon: iconSchema.optional(),
  /** Create the note inside another note. */
  parentId: z.uuid().nullable().optional(),
  blocks: blockListSchema.default([]),
});
export type CreateNoteRequest = z.input<typeof createNoteSchema>;

export const updateNoteSchema = z
  .object({
    title: titleSchema.optional(),
    icon: iconSchema.optional(),
    archived: z.boolean().optional(),
    favorite: z.boolean().optional(),
    /** Replaces the note's content: send the whole list, as the editor holds it. */
    blocks: blockListSchema.optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    error: 'Nothing to update.',
  });
export type UpdateNoteRequest = z.input<typeof updateNoteSchema>;

export const noteViews = ['active', 'archived', 'favorites', 'trash'] as const;

export const listNotesQuerySchema = z.object({
  /** active: not archived or trashed · archived · favorites (yours, not trashed) · trash. */
  view: z.enum(noteViews).default('active'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  /** `nextCursor` from the previous page. */
  cursor: z.string().min(1).max(200).optional(),
});
export type ListNotesQuery = z.input<typeof listNotesQuerySchema>;

export type NoteSummary = {
  id: string;
  parentId: string | null;
  title: string;
  icon: string | null;
  /** Whether the signed-in user has favorited the note. */
  favorite: boolean;
  archivedAt: string | null;
  /** Set while the note is in the trash. */
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type NoteBlock = {
  id: string;
  type: BlockType;
  content: BlockContent;
  /** Increments each time the block changes. */
  version: number;
  updatedAt: string;
};

export type Note = NoteSummary & { blocks: NoteBlock[] };

export type NoteList = {
  /** Most recently edited first. */
  items: NoteSummary[];
  /** Pass as `cursor` to get the next page; null on the last page. */
  nextCursor: string | null;
};
