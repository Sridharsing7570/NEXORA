import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  BlockContent,
  createNoteSchema,
  listNotesQuerySchema,
  Note,
  NoteBlock,
  NoteList,
  NoteSummary,
  updateNoteSchema,
} from '@repo/api';
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';

import { isUniqueViolation } from '../common/database-errors';
import { keyAfter, sequentialKeys } from '../common/positions';
import { DB, type Database, type DbExecutor } from '../db';
import {
  blocks,
  pageFavorites,
  pages,
  searchDocuments,
  workspaceMembers,
} from '../db/schema';

/** Requests after Zod parsing (defaults applied). */
export type ParsedCreateNote = z.output<typeof createNoteSchema>;
export type ParsedUpdateNote = z.output<typeof updateNoteSchema>;
export type ParsedListQuery = z.output<typeof listNotesQuerySchema>;
type ParsedBlock = ParsedCreateNote['blocks'][number];

type PageRow = typeof pages.$inferSelect;
type BlockRow = typeof blocks.$inferSelect;

/** Who is acting, and in which workspace. */
export type NoteScope = { userId: string; workspaceId: string };

@Injectable()
export class NotesService {
  constructor(@Inject(DB) private readonly db: Database) {}

  async list(scope: NoteScope, query: ParsedListQuery): Promise<NoteList> {
    await this.assertMember(scope);
    const after = query.cursor ? decodeCursor(query.cursor) : null;

    const viewFilter = {
      active: and(isNull(pages.deletedAt), isNull(pages.archivedAt)),
      archived: and(isNull(pages.deletedAt), isNotNull(pages.archivedAt)),
      favorites: and(isNull(pages.deletedAt), isNotNull(pageFavorites.pageId)),
      trash: isNotNull(pages.deletedAt),
    }[query.view];

    const rows = await this.db
      .select({
        page: pages,
        favorite: sql<boolean>`${pageFavorites.pageId} is not null`,
        // Full-precision timestamp for the cursor; a JS Date would drop the microseconds.
        cursorAt: sql<string>`${pages.updatedAt}::text`,
      })
      .from(pages)
      .leftJoin(
        pageFavorites,
        and(
          eq(pageFavorites.pageId, pages.id),
          eq(pageFavorites.userId, scope.userId),
        ),
      )
      .where(
        and(
          eq(pages.workspaceId, scope.workspaceId),
          viewFilter,
          after
            ? sql`(${pages.updatedAt}, ${pages.id}) < (${after.updatedAt}::timestamptz, ${after.id}::uuid)`
            : undefined,
        ),
      )
      .orderBy(desc(pages.updatedAt), desc(pages.id))
      .limit(query.limit + 1);

    const hasMore = rows.length > query.limit;
    const pageRows = hasMore ? rows.slice(0, query.limit) : rows;
    const last = pageRows.at(-1);

    return {
      items: pageRows.map((row) => toSummary(row.page, row.favorite)),
      nextCursor:
        hasMore && last
          ? encodeCursor({ updatedAt: last.cursorAt, id: last.page.id })
          : null,
    };
  }

  async get(scope: NoteScope, noteId: string): Promise<Note> {
    await this.assertMember(scope);
    return this.load(this.db, scope, noteId);
  }

  async create(scope: NoteScope, input: ParsedCreateNote): Promise<Note> {
    await this.assertMember(scope);

    return this.db.transaction(async (tx) => {
      const parentId = input.parentId ?? null;
      if (parentId) {
        await this.findLivePage(tx, scope.workspaceId, parentId, 'Parent note not found.');
      }

      const [lastSibling] = await tx
        .select({ position: pages.position })
        .from(pages)
        .where(
          and(
            eq(pages.workspaceId, scope.workspaceId),
            parentId ? eq(pages.parentId, parentId) : isNull(pages.parentId),
            isNull(pages.deletedAt),
          ),
        )
        .orderBy(desc(pages.position))
        .limit(1);

      const [page] = await tx
        .insert(pages)
        .values({
          workspaceId: scope.workspaceId,
          parentId,
          title: input.title,
          icon: input.icon ?? null,
          position: keyAfter(lastSibling?.position),
          createdBy: scope.userId,
          updatedBy: scope.userId,
        })
        .returning({ id: pages.id });
      if (!page) {
        throw new Error('Page insert returned no row');
      }

      await this.replaceBlocks(tx, scope, page.id, input.blocks);
      await this.syncSearchDocuments(tx, scope.workspaceId, [page.id]);
      return this.load(tx, scope, page.id);
    });
  }

  async update(
    scope: NoteScope,
    noteId: string,
    changes: ParsedUpdateNote,
  ): Promise<Note> {
    await this.assertMember(scope);

    return this.db.transaction(async (tx) => {
      // Lock the note so two saves of the same note apply one after the other.
      const [page] = await tx
        .select({ id: pages.id, archivedAt: pages.archivedAt })
        .from(pages)
        .where(
          and(
            eq(pages.workspaceId, scope.workspaceId),
            eq(pages.id, noteId),
            isNull(pages.deletedAt),
          ),
        )
        .for('update');
      if (!page) {
        throw new NotFoundException('Note not found.');
      }

      if (changes.favorite !== undefined) {
        await this.setFavorite(tx, scope, noteId, changes.favorite);
      }

      const contentChanged =
        changes.title !== undefined ||
        changes.icon !== undefined ||
        changes.archived !== undefined ||
        changes.blocks !== undefined;

      if (contentChanged) {
        if (changes.blocks !== undefined) {
          await this.replaceBlocks(tx, scope, noteId, changes.blocks);
        }
        // Always touch the page, so `updatedAt` reflects block-only edits too.
        await tx
          .update(pages)
          .set({
            updatedBy: scope.userId,
            ...(changes.title !== undefined && { title: changes.title }),
            ...(changes.icon !== undefined && { icon: changes.icon }),
            ...(changes.archived !== undefined && {
              // Keep the original archive date if it is archived again.
              archivedAt: changes.archived ? (page.archivedAt ?? new Date()) : null,
            }),
          })
          .where(eq(pages.id, noteId));
        await this.syncSearchDocuments(tx, scope.workspaceId, [noteId]);
      }

      return this.load(tx, scope, noteId);
    });
  }

  /** Moves the note and its sub-notes to the trash. */
  async trash(scope: NoteScope, noteId: string): Promise<void> {
    await this.assertMember(scope);

    await this.db.transaction(async (tx) => {
      await this.findLivePage(tx, scope.workspaceId, noteId, 'Note not found.');
      const result = await tx.execute<{ id: string }>(sql`
        with recursive subtree as (
          select id from pages where workspace_id = ${scope.workspaceId} and id = ${noteId}
          union all
          select child.id from pages child
          join subtree on child.parent_id = subtree.id
          where child.workspace_id = ${scope.workspaceId}
        )
        update pages set deleted_at = now(), updated_at = now(), updated_by = ${scope.userId}
        where id in (select id from subtree) and deleted_at is null
        returning id
      `);
      const ids = result.rows.map((row) => row.id);
      // Trashed notes leave search; restore puts them back.
      await tx
        .delete(searchDocuments)
        .where(
          and(
            eq(searchDocuments.entityType, 'page'),
            inArray(searchDocuments.entityId, ids),
          ),
        );
    });
  }

  /**
   * Takes the note out of the trash, with the sub-notes that were trashed along with it. If its
   * parent is still in the trash, the note moves to the top level.
   */
  async restore(scope: NoteScope, noteId: string): Promise<Note> {
    await this.assertMember(scope);

    return this.db.transaction(async (tx) => {
      const [page] = await tx
        .select({ deletedAt: pages.deletedAt, parentId: pages.parentId })
        .from(pages)
        .where(
          and(
            eq(pages.workspaceId, scope.workspaceId),
            eq(pages.id, noteId),
            isNotNull(pages.deletedAt),
          ),
        )
        .for('update');
      if (!page) {
        throw new NotFoundException('Note not found in the trash.');
      }

      const parentGone =
        page.parentId !== null &&
        !(await this.isLive(tx, scope.workspaceId, page.parentId));

      // Sub-notes trashed in the same operation share its deleted_at; ones trashed earlier stay.
      const result = await tx.execute<{ id: string }>(sql`
        with recursive subtree as (
          select id from pages where workspace_id = ${scope.workspaceId} and id = ${noteId}
          union all
          select child.id from pages child
          join subtree on child.parent_id = subtree.id
          where child.workspace_id = ${scope.workspaceId}
            -- Compared in SQL: a JS Date would drop the microseconds and match nothing.
            and child.deleted_at = (select deleted_at from pages where id = ${noteId})
        )
        update pages set deleted_at = null, updated_at = now(), updated_by = ${scope.userId}
        where id in (select id from subtree)
        returning id
      `);

      if (parentGone) {
        await tx.update(pages).set({ parentId: null }).where(eq(pages.id, noteId));
      }

      await this.syncSearchDocuments(
        tx,
        scope.workspaceId,
        result.rows.map((row) => row.id),
      );
      return this.load(tx, scope, noteId);
    });
  }

  /** Permanently deletes a trashed note and everything under it. */
  async deletePermanently(scope: NoteScope, noteId: string): Promise<void> {
    await this.assertMember(scope);

    await this.db.transaction(async (tx) => {
      const [page] = await tx
        .select({ deletedAt: pages.deletedAt })
        .from(pages)
        .where(and(eq(pages.workspaceId, scope.workspaceId), eq(pages.id, noteId)))
        .for('update');
      if (!page) {
        throw new NotFoundException('Note not found.');
      }
      if (!page.deletedAt) {
        throw new ConflictException('Move the note to the trash before deleting it permanently.');
      }

      // search_documents has no foreign key to pages, so remove the subtree's rows explicitly.
      // Sub-notes, blocks, tags and favorites go with the page through ON DELETE CASCADE.
      await tx.execute(sql`
        with recursive subtree as (
          select id from pages where workspace_id = ${scope.workspaceId} and id = ${noteId}
          union all
          select child.id from pages child
          join subtree on child.parent_id = subtree.id
          where child.workspace_id = ${scope.workspaceId}
        )
        delete from search_documents
        where entity_type = 'page' and entity_id in (select id from subtree)
      `);
      await tx.delete(pages).where(eq(pages.id, noteId));
    });
  }

  // -------------------------------------------------------------------------------------------

  /** 404 rather than 403 for workspaces the user is not in, so ids of others' workspaces don't leak. */
  private async assertMember(scope: NoteScope): Promise<void> {
    const [membership] = await this.db
      .select({ userId: workspaceMembers.userId })
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspaceId, scope.workspaceId),
          eq(workspaceMembers.userId, scope.userId),
        ),
      )
      .limit(1);
    if (!membership) {
      throw new NotFoundException('Workspace not found.');
    }
  }

  private async isLive(
    executor: DbExecutor,
    workspaceId: string,
    pageId: string,
  ): Promise<boolean> {
    const [row] = await executor
      .select({ id: pages.id })
      .from(pages)
      .where(
        and(
          eq(pages.workspaceId, workspaceId),
          eq(pages.id, pageId),
          isNull(pages.deletedAt),
        ),
      )
      .limit(1);
    return row !== undefined;
  }

  private async findLivePage(
    executor: DbExecutor,
    workspaceId: string,
    pageId: string,
    notFoundMessage: string,
  ): Promise<void> {
    if (!(await this.isLive(executor, workspaceId, pageId))) {
      throw new NotFoundException(notFoundMessage);
    }
  }

  private async setFavorite(
    executor: DbExecutor,
    scope: NoteScope,
    noteId: string,
    favorite: boolean,
  ): Promise<void> {
    if (favorite) {
      await executor
        .insert(pageFavorites)
        .values({
          userId: scope.userId,
          workspaceId: scope.workspaceId,
          pageId: noteId,
        })
        .onConflictDoNothing();
    } else {
      await executor
        .delete(pageFavorites)
        .where(
          and(
            eq(pageFavorites.userId, scope.userId),
            eq(pageFavorites.pageId, noteId),
          ),
        );
    }
  }

  /**
   * Makes the note's blocks match `input`: keeps blocks whose id is listed (bumping `version`
   * only if they changed), inserts new ones and deletes the rest. Positions follow array order.
   */
  private async replaceBlocks(
    tx: DbExecutor,
    scope: NoteScope,
    pageId: string,
    input: ParsedBlock[],
  ): Promise<void> {
    const existing = await tx
      .select()
      .from(blocks)
      .where(eq(blocks.pageId, pageId));
    const existingById = new Map(existing.map((block) => [block.id, block]));
    const positions = sequentialKeys(input.length);

    const keptIds = new Set<string>();
    const inserts: (typeof blocks.$inferInsert)[] = [];

    for (const [index, block] of input.entries()) {
      const position = positions[index]!;
      const current = block.id ? existingById.get(block.id) : undefined;

      if (!current) {
        inserts.push({
          ...(block.id && { id: block.id }),
          workspaceId: scope.workspaceId,
          pageId,
          type: block.type,
          content: block.content,
          position,
          createdBy: scope.userId,
        });
        continue;
      }

      keptIds.add(current.id);
      if (blockChanged(current, block, position)) {
        await tx
          .update(blocks)
          .set({
            type: block.type,
            content: block.content,
            position,
            version: sql`${blocks.version} + 1`,
          })
          .where(eq(blocks.id, current.id));
      }
    }

    const removed = existing
      .filter((block) => !keptIds.has(block.id))
      .map((block) => block.id);
    if (removed.length > 0) {
      await tx.delete(blocks).where(inArray(blocks.id, removed));
    }

    if (inserts.length > 0) {
      try {
        await tx.insert(blocks).values(inserts);
      } catch (error) {
        // A client-supplied id that already belongs to a block of another note.
        if (isUniqueViolation(error, 'blocks_pkey')) {
          throw new BadRequestException('A block id is already in use by another note.');
        }
        throw error;
      }
    }
  }

  /**
   * Rebuilds the search rows of live pages from their title, block text, tags and collections.
   * Runs in the caller's transaction, so search never shows a half-saved note.
   */
  private async syncSearchDocuments(
    tx: DbExecutor,
    workspaceId: string,
    pageIds: string[],
  ): Promise<void> {
    if (pageIds.length === 0) return;
    await tx.execute(sql`
      insert into search_documents (workspace_id, entity_type, entity_id, title, body, tag_ids, collection_ids)
      select
        p.workspace_id,
        'page',
        p.id,
        p.title,
        coalesce(
          (select string_agg(b.content->>'text', E'\n' order by b.position)
             from blocks b where b.page_id = p.id and b.content ? 'text'),
          ''
        ),
        coalesce((select array_agg(pt.tag_id) from page_tags pt where pt.page_id = p.id), '{}'),
        coalesce((select array_agg(cp.collection_id) from collection_pages cp where cp.page_id = p.id), '{}')
      from pages p
      where p.workspace_id = ${workspaceId}
        and p.id in (${sql.join(
          pageIds.map((id) => sql`${id}::uuid`),
          sql`, `,
        )})
        and p.deleted_at is null
      on conflict (entity_type, entity_id) do update set
        title = excluded.title,
        body = excluded.body,
        tag_ids = excluded.tag_ids,
        collection_ids = excluded.collection_ids,
        updated_at = now()
    `);
  }

  private async load(
    executor: DbExecutor,
    scope: NoteScope,
    noteId: string,
  ): Promise<Note> {
    const [row] = await executor
      .select({
        page: pages,
        favorite: sql<boolean>`${pageFavorites.pageId} is not null`,
      })
      .from(pages)
      .leftJoin(
        pageFavorites,
        and(
          eq(pageFavorites.pageId, pages.id),
          eq(pageFavorites.userId, scope.userId),
        ),
      )
      .where(and(eq(pages.workspaceId, scope.workspaceId), eq(pages.id, noteId)))
      .limit(1);
    if (!row) {
      throw new NotFoundException('Note not found.');
    }

    const blockRows = await executor
      .select()
      .from(blocks)
      .where(and(eq(blocks.pageId, noteId), isNull(blocks.parentBlockId)))
      .orderBy(asc(blocks.position), asc(blocks.id));

    return { ...toSummary(row.page, row.favorite), blocks: blockRows.map(toBlock) };
  }
}

// ---------------------------------------------------------------------------------------------

export function toSummary(page: PageRow, favorite: boolean): NoteSummary {
  return {
    id: page.id,
    parentId: page.parentId,
    title: page.title,
    icon: page.icon,
    favorite,
    archivedAt: page.archivedAt?.toISOString() ?? null,
    deletedAt: page.deletedAt?.toISOString() ?? null,
    createdAt: page.createdAt.toISOString(),
    updatedAt: page.updatedAt.toISOString(),
  };
}

export function toBlock(block: BlockRow): NoteBlock {
  return {
    id: block.id,
    type: block.type,
    content: block.content as BlockContent,
    version: block.version,
    updatedAt: block.updatedAt.toISOString(),
  };
}

/** Whether saving `next` at `position` would change the stored block. */
export function blockChanged(
  current: Pick<BlockRow, 'type' | 'content' | 'position'>,
  next: ParsedBlock,
  position: string,
): boolean {
  return (
    current.type !== next.type ||
    current.position !== position ||
    !sameContent(current.content as BlockContent, next.content)
  );
}

/**
 * Compares block payloads key by key. jsonb does not keep key order, so comparing JSON strings
 * would report changes that are not there. Absent and undefined keys are treated alike.
 */
export function sameContent(a: BlockContent, b: BlockContent): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof BlockContent>;
  for (const key of keys) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

type Cursor = { updatedAt: string; id: string };

export function encodeCursor(cursor: Cursor): string {
  return Buffer.from(`${cursor.updatedAt}|${cursor.id}`).toString('base64url');
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function decodeCursor(value: string): Cursor {
  const [updatedAt, id, extra] = Buffer.from(value, 'base64url').toString().split('|');
  if (
    !updatedAt ||
    !id ||
    extra !== undefined ||
    !UUID.test(id) ||
    Number.isNaN(Date.parse(updatedAt))
  ) {
    throw new BadRequestException('Invalid cursor.');
  }
  return { updatedAt, id };
}
