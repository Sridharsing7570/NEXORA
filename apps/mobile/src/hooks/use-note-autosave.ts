import type { UpdateNoteRequest } from '@repo/api/notes/notes.schemas';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { errorMessage } from '@/lib/api';
import { SaveQueue, type PendingChanges, type QueueStatus } from '@/lib/note-save-queue';
import { isBlankDraft, toBlockInput, trackSave, type EditorBlock } from '@/lib/notes';
import { notesApi } from '@/lib/notes-api';

/** Wait this long after the last keystroke before saving. */
const DEBOUNCE_MS = 800;

export type SaveStatus = QueueStatus;

type NoteChanges = {
  content: { title: string; blocks: EditorBlock[] };
  favorite: boolean;
  archived: boolean;
};
type Flags = Pick<PendingChanges<NoteChanges>, 'favorite' | 'archived'>;

/**
 * Saves a note as it is edited. Content saves are debounced; favorite and archive go out at
 * once. Ordering and retries are handled by SaveQueue. A new note (`noteId` null) is created on
 * the server only once it has some content.
 */
export function useNoteAutosave(workspaceId: string | null, initialNoteId: string | null) {
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [error, setError] = useState<string | null>(null);

  const noteId = useRef(initialNoteId);
  const workspace = useRef(workspaceId);
  useEffect(() => {
    workspace.current = workspaceId;
  }, [workspaceId]);
  /** Favorite/archive set on a new note before it had content; applied when it is created. */
  const deferredFlags = useRef<Flags>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const send = async (batch: PendingChanges<NoteChanges>): Promise<void> => {
    const workspaceId = workspace.current;
    if (!workspaceId) throw new Error('Your workspace has not loaded yet.');

    if (!noteId.current) {
      const flags: Flags = { ...deferredFlags.current };
      if (batch.favorite !== undefined) flags.favorite = batch.favorite;
      if (batch.archived !== undefined) flags.archived = batch.archived;
      // Nothing typed yet: don't create an empty note, but remember the flags.
      if (!batch.content || isBlankDraft(batch.content.title, batch.content.blocks)) {
        deferredFlags.current = flags;
        return;
      }
      const created = await notesApi.create(workspaceId, {
        title: batch.content.title,
        blocks: batch.content.blocks.map(toBlockInput),
      });
      noteId.current = created.id;
      deferredFlags.current = {};
      if (flags.favorite === undefined && flags.archived === undefined) return;
      batch = flags;
    }

    const body: UpdateNoteRequest = {
      ...(batch.content && {
        title: batch.content.title,
        blocks: batch.content.blocks.map(toBlockInput),
      }),
      ...(batch.favorite !== undefined && { favorite: batch.favorite }),
      ...(batch.archived !== undefined && { archived: batch.archived }),
    };
    if (Object.keys(body).length === 0) return;
    await notesApi.update(workspaceId, noteId.current, body);
  };

  // One queue for the editor's lifetime; `send` reads the latest values through refs.
  const [queue] = useState(
    () =>
      new SaveQueue<NoteChanges>(
        (batch) => send(batch),
        (next, caught) => {
          // A blank new note was "saved" without creating anything: nothing to report.
          setStatus(next === 'saved' && !noteId.current ? 'idle' : next);
          setError(caught ? errorMessage(caught) : null);
        },
      ),
  );

  const flush = useCallback((): Promise<void> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    return trackSave(queue.flush());
  }, [queue]);

  const flushQuietly = useCallback(() => {
    // Errors are already shown through `status`/`error`.
    flush().catch(() => undefined);
  }, [flush]);

  const saveContent = useCallback(
    (title: string, blocks: EditorBlock[]) => {
      queue.enqueue({ content: { title, blocks } });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flushQuietly, DEBOUNCE_MS);
    },
    [queue, flushQuietly],
  );

  const saveFlags = useCallback(
    (flags: Flags) => {
      queue.enqueue(flags);
      flushQuietly();
    },
    [queue, flushQuietly],
  );

  // Save right away when the app goes to the background (it may be killed there) and when the
  // editor closes.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') flushQuietly();
    });
    return () => {
      subscription.remove();
      flushQuietly();
    };
  }, [flushQuietly]);

  return {
    status,
    error,
    /** The note's id: set once a new note has been created on the server. */
    getNoteId: () => noteId.current,
    saveContent,
    saveFlags,
    flush,
  };
}
