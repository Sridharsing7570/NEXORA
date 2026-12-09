import type { NoteSummary } from '@repo/api/notes/notes.schemas';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

import { errorMessage } from '@/lib/api';
import { saveSettled } from '@/lib/notes';
import { notesApi } from '@/lib/notes-api';
import { useWorkspace } from '@/hooks/use-workspace';

export type NotesView = 'active' | 'archived' | 'favorites' | 'trash';

type State = {
  items: NoteSummary[];
  nextCursor: string | null;
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  loadingMore: boolean;
};

const initial: State = { items: [], nextCursor: null, status: 'loading', error: null, loadingMore: false };

/**
 * One view of the notes list, most recently edited first. Reloads whenever the screen comes
 * into focus, after any save still running from the editor has finished.
 */
export function useNotes(view: NotesView, limit = 100) {
  const { workspaceId, reload: reloadWorkspace } = useWorkspace();
  const [state, setState] = useState<State>(initial);
  // Ignores responses from an older request (e.g. after switching filters quickly).
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    if (!workspaceId) {
      setState({ ...initial, status: 'error', error: 'Your workspace has not loaded yet.' });
      return;
    }
    setState((current) => ({ ...current, status: current.items.length ? current.status : 'loading', error: null }));
    try {
      await saveSettled();
      const page = await notesApi.list(workspaceId, { view, limit });
      if (id !== requestId.current) return;
      setState({ items: page.items, nextCursor: page.nextCursor, status: 'ready', error: null, loadingMore: false });
    } catch (error) {
      if (id !== requestId.current) return;
      setState((current) => ({ ...current, status: 'error', error: errorMessage(error) }));
    }
  }, [workspaceId, view, limit]);

  useFocusEffect(
    useCallback(() => {
      // Clear the previous view's rows so a filter switch never shows the wrong list.
      setState(initial);
      void load();
    }, [load]),
  );

  const loadMore = useCallback(async () => {
    if (!workspaceId || !state.nextCursor || state.loadingMore) return;
    const id = requestId.current;
    setState((current) => ({ ...current, loadingMore: true }));
    try {
      const page = await notesApi.list(workspaceId, { view, limit, cursor: state.nextCursor });
      if (id !== requestId.current) return;
      setState((current) => ({
        ...current,
        items: [...current.items, ...page.items],
        nextCursor: page.nextCursor,
        loadingMore: false,
      }));
    } catch (error) {
      if (id !== requestId.current) return;
      setState((current) => ({ ...current, loadingMore: false, error: errorMessage(error) }));
    }
  }, [workspaceId, view, limit, state.nextCursor, state.loadingMore]);

  const retry = useCallback(async () => {
    if (!workspaceId) {
      await reloadWorkspace().catch(() => undefined);
    }
    await load();
  }, [workspaceId, reloadWorkspace, load]);

  return { ...state, reload: load, loadMore, retry };
}
