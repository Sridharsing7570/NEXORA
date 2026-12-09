import type {
  BlockInput,
  CreateNoteRequest,
  ListNotesQuery,
  Note,
  NoteList,
  UpdateNoteRequest,
} from '@repo/api/notes/notes.schemas';

import { api } from '@/lib/api';

const base = (workspaceId: string) => `/workspaces/${encodeURIComponent(workspaceId)}/notes`;
const one = (workspaceId: string, noteId: string) => `${base(workspaceId)}/${encodeURIComponent(noteId)}`;

/** Typed calls to the notes API. */
export const notesApi = {
  list: (workspaceId: string, query: ListNotesQuery = {}) => {
    const params = new URLSearchParams();
    if (query.view) params.set('view', query.view);
    if (query.limit) params.set('limit', String(query.limit));
    if (query.cursor) params.set('cursor', query.cursor);
    const search = params.toString();
    return api<NoteList>(`${base(workspaceId)}${search ? `?${search}` : ''}`);
  },

  get: (workspaceId: string, noteId: string) => api<Note>(one(workspaceId, noteId)),

  create: (workspaceId: string, body: CreateNoteRequest) =>
    api<Note>(base(workspaceId), { method: 'POST', body }),

  update: (workspaceId: string, noteId: string, body: UpdateNoteRequest) =>
    api<Note>(one(workspaceId, noteId), { method: 'PATCH', body }),

  trash: (workspaceId: string, noteId: string) => api<void>(one(workspaceId, noteId), { method: 'DELETE' }),

  restore: (workspaceId: string, noteId: string) =>
    api<Note>(`${one(workspaceId, noteId)}/restore`, { method: 'POST' }),

  deletePermanently: (workspaceId: string, noteId: string) =>
    api<void>(`${one(workspaceId, noteId)}/permanent`, { method: 'DELETE' }),
};

export type { BlockInput, Note, NoteList };
