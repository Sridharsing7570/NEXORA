import {
  blockContentSchema,
  type BlockInput,
  type BlockType,
  type NoteBlock,
} from '@repo/api/notes/notes.schemas';

export type { BlockType };

/** A block as the editor holds it: one plain-text field per block. */
export type EditorBlock = {
  id: string;
  type: BlockType;
  content: string;
  checked?: boolean;
};

/**
 * Block ids are made on the device so a block keeps its id from the first keystroke, and the
 * server keeps it across saves. Ids only need to be unique, not secret, so Math.random is a
 * fallback when the runtime has no Web Crypto.
 */
export function newBlockId(): string {
  const bytes = new Uint8Array(16);
  const crypto = (globalThis as { crypto?: { getRandomValues?: (array: Uint8Array) => Uint8Array } }).crypto;
  if (crypto?.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  // UUID version 4, RFC 9562 variant.
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function emptyBlock(type: BlockType = 'paragraph'): EditorBlock {
  return { id: newBlockId(), type, content: '', checked: type === 'todo' ? false : undefined };
}

const isValidUrl = (value: string) => blockContentSchema.shape.url.safeParse(value).success;

export function fromNoteBlock(block: NoteBlock): EditorBlock {
  return {
    id: block.id,
    type: block.type,
    content: block.content.text ?? block.content.url ?? '',
    checked: block.type === 'todo' ? Boolean(block.content.checked) : undefined,
  };
}

export function toBlockInput(block: EditorBlock): BlockInput {
  const content: NonNullable<BlockInput['content']> = {};
  if (block.type !== 'divider' && block.type !== 'image' && block.content) {
    content.text = block.content;
  }
  if (block.type === 'todo') {
    content.checked = Boolean(block.checked);
  }
  // A link is saved as text while it is being typed, and as a URL once it is a valid one.
  if (block.type === 'link' && isValidUrl(block.content.trim())) {
    content.url = block.content.trim();
  }
  return { id: block.id, type: block.type, content };
}

/** True when there is nothing worth saving yet (a new note the user has not typed in). */
export function isBlankDraft(title: string, blocks: EditorBlock[]): boolean {
  return title.trim() === '' && blocks.every((block) => block.content.trim() === '' && !block.checked);
}

/** "just now", "5 min ago", "3 h ago", "yesterday", "Mon 8", "8 Dec 2025". */
export function editedLabel(iso: string, now = new Date()): string {
  const date = new Date(iso);
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 24 && date.getDate() === now.getDate()) return `${Math.floor(minutes / 60)} h ago`;

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'yesterday';
  if (minutes < 60 * 24 * 6) {
    return date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' });
  }
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }),
  });
}

// ---------------------------------------------------------------------------------------------
// Saves still running when the editor closes. The notes list waits for them before it reloads,
// so a note you just wrote is already in the list.
// ---------------------------------------------------------------------------------------------

const runningSaves = new Set<Promise<unknown>>();

export function trackSave<T>(save: Promise<T>): Promise<T> {
  runningSaves.add(save);
  const done = () => runningSaves.delete(save);
  save.then(done, done);
  return save;
}

export async function saveSettled(): Promise<void> {
  await Promise.allSettled([...runningSaves]);
}
