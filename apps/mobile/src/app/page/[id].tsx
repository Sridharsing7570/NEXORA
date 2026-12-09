import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { blockTypes, BlockView } from '@/components/editor/block-view';
import { Icon, type IconName } from '@/components/icon';
import { StackHeader } from '@/components/stack-header';
import { ActionSheet } from '@/components/ui/action-sheet';
import { ThemedText } from '@/components/themed-text';
import { EmptyState, IconButton, PillButton, Rule } from '@/components/ui/primitives';
import { Fonts, MaxContentWidth, Radius, Spacing, TouchTarget } from '@/constants/theme';
import { useNoteAutosave, type SaveStatus } from '@/hooks/use-note-autosave';
import { useTheme } from '@/hooks/use-theme';
import { useWorkspace } from '@/hooks/use-workspace';
import { ApiError, errorMessage } from '@/lib/api';
import { emptyBlock, fromNoteBlock, type BlockType, type EditorBlock as Block } from '@/lib/notes';
import { notesApi } from '@/lib/notes-api';

/** Block types the toolbar can switch the focused block to in one tap. */
const quickTypes: { type: BlockType; label: string; icon: IconName }[] = [
  { type: 'heading2', label: 'Turn into heading', icon: 'heading' },
  { type: 'bulleted_list', label: 'Turn into bulleted list', icon: 'bulletList' },
  { type: 'todo', label: 'Turn into to-do', icon: 'todo' },
  { type: 'quote', label: 'Turn into quote', icon: 'quote' },
  { type: 'code', label: 'Turn into code', icon: 'code' },
];

type LoadState = { status: 'loading' } | { status: 'ready' } | { status: 'error'; message: string; missing: boolean };

/**
 * Block editor: one plain-text input per block. Changes save automatically (see
 * useNoteAutosave); a new note is created on the server once it has content.
 */
export default function PageEditorScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const { workspaceId } = useWorkspace();
  const autosave = useNoteAutosave(workspaceId, isNew ? null : id);

  const [load, setLoad] = useState<LoadState>(isNew ? { status: 'ready' } : { status: 'loading' });
  const [title, setTitle] = useState('');
  const [favorite, setFavorite] = useState(false);
  const [archived, setArchived] = useState(false);
  const [trashed, setTrashed] = useState(false);
  const [blocks, setBlocks] = useState<Block[]>(() => [emptyBlock()]);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  /** Set by user edits only, so loading the note does not trigger a save. */
  const edited = useRef(false);

  const fetchNote = useCallback(async () => {
    if (isNew) return;
    if (!workspaceId) {
      setLoad({ status: 'error', message: 'Your workspace has not loaded yet.', missing: false });
      return;
    }
    setLoad({ status: 'loading' });
    try {
      const note = await notesApi.get(workspaceId, id);
      setTitle(note.title);
      setFavorite(note.favorite);
      setArchived(note.archivedAt !== null);
      setTrashed(note.deletedAt !== null);
      setBlocks(note.blocks.length > 0 ? note.blocks.map(fromNoteBlock) : [emptyBlock()]);
      setLoad({ status: 'ready' });
    } catch (error) {
      const missing = error instanceof ApiError && error.status === 404;
      setLoad({ status: 'error', message: missing ? 'This note was deleted.' : errorMessage(error), missing });
    }
  }, [isNew, workspaceId, id]);

  useEffect(() => {
    void fetchNote();
  }, [fetchNote]);

  const { saveContent } = autosave;
  useEffect(() => {
    if (edited.current) saveContent(title, blocks);
  }, [title, blocks, saveContent]);

  const changeTitle = (value: string) => {
    edited.current = true;
    setTitle(value);
  };

  const updateBlock = (blockId: string, patch: Partial<Block>) => {
    edited.current = true;
    setBlocks((current) => current.map((block) => (block.id === blockId ? { ...block, ...patch } : block)));
  };

  const insertBlock = (type: BlockType) => {
    edited.current = true;
    const block = emptyBlock(type);
    setBlocks((current) => {
      const index = current.findIndex((item) => item.id === focusedId);
      if (index < 0) return [...current, block];
      return [...current.slice(0, index + 1), block, ...current.slice(index + 1)];
    });
    setFocusedId(block.id);
    setMenuOpen(false);
  };

  const convertFocused = (type: BlockType) => {
    if (!focusedId || trashed) return;
    const focused = blocks.find((block) => block.id === focusedId);
    // Tapping the active type again turns the block back into plain text.
    updateBlock(focusedId, { type: focused?.type === type ? 'paragraph' : type });
  };

  const toggleFavorite = () => {
    const next = !favorite;
    setFavorite(next);
    autosave.saveFlags({ favorite: next });
  };

  const moveToTrash = async () => {
    try {
      await autosave.flush();
      const noteId = autosave.getNoteId();
      if (workspaceId && noteId) await notesApi.trash(workspaceId, noteId);
      router.back();
    } catch (error) {
      Alert.alert('Could not move to trash', errorMessage(error));
    }
  };

  const toggleArchived = () => {
    setArchived(!archived);
    autosave.saveFlags({ archived: !archived });
  };

  const words = countWords(title, blocks);
  const sheetSubtitle = [`${words} ${words === 1 ? 'word' : 'words'}`, archived ? 'Archived' : null]
    .filter(Boolean)
    .join(' · ');

  const restore = async () => {
    if (!workspaceId) return;
    try {
      const note = await notesApi.restore(workspaceId, id);
      setTrashed(false);
      setArchived(note.archivedAt !== null);
    } catch (error) {
      Alert.alert('Could not restore', errorMessage(error));
    }
  };

  const deleteForever = () =>
    Alert.alert('Delete forever?', 'This note and its sub-pages will be gone for good.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete forever',
        style: 'destructive',
        onPress: async () => {
          if (!workspaceId) return;
          try {
            await notesApi.deletePermanently(workspaceId, id);
            router.back();
          } catch (error) {
            Alert.alert('Could not delete', errorMessage(error));
          }
        },
      },
    ]);

  // Numbered list items count up within each consecutive run.
  const listNumbers = blocks.reduce<number[]>((numbers, block, index) => {
    const previous = index > 0 && blocks[index - 1]?.type === 'numbered_list' ? (numbers[index - 1] ?? 0) : 0;
    numbers.push(block.type === 'numbered_list' ? previous + 1 : 0);
    return numbers;
  }, []);

  const header = (
    <View style={{ paddingTop: insets.top }}>
      <StackHeader
        backLabel="Notes"
        actions={
          load.status === 'ready' && !trashed ? (
            <View style={styles.actions}>
              <SaveIndicator status={autosave.status} error={autosave.error} onRetry={autosave.flush} />
              <IconButton
                icon={favorite ? 'star' : 'starOutline'}
                label={favorite ? 'Remove from favorites' : 'Add to favorites'}
                color={favorite ? theme.accent : theme.text}
                onPress={toggleFavorite}
              />
              <IconButton icon="more" label="More actions" onPress={() => setActionsOpen(true)} />
            </View>
          ) : undefined
        }
      />
    </View>
  );

  if (load.status !== 'ready') {
    return (
      <View style={[styles.root, { backgroundColor: theme.background }]}>
        {header}
        <View style={styles.centered}>
          {load.status === 'loading' ? (
            <ActivityIndicator color={theme.textSecondary} />
          ) : (
            <>
              <EmptyState title={load.missing ? 'Note not found' : 'Could not open note'} message={load.message} />
              {load.missing ? null : <PillButton label="Try again" onPress={() => void fetchNote()} />}
            </>
          )}
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.root, { backgroundColor: theme.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {header}

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        {trashed ? (
          <View style={[styles.banner, { borderColor: theme.border }]}>
            <ThemedText type="small" themeColor="textSecondary">
              This note is in the trash.
            </ThemedText>
            <View style={styles.bannerActions}>
              <PillButton label="Restore" onPress={() => void restore()} />
              <PillButton label="Delete forever" filled={false} onPress={deleteForever} />
            </View>
          </View>
        ) : archived ? (
          <ThemedText type="overline" themeColor="textSecondary">
            Archived
          </ThemedText>
        ) : null}

        <TextInput
          value={title}
          onChangeText={changeTitle}
          editable={!trashed}
          placeholder="Untitled"
          placeholderTextColor={theme.textSecondary}
          accessibilityLabel="Page title"
          multiline
          autoFocus={isNew}
          style={[styles.title, { color: theme.text }]}
        />

        <Rule strong style={styles.titleRule} />

        <View style={styles.blocks}>
          {blocks.map((block, index) => (
            <BlockView
              key={block.id}
              block={block}
              listNumber={listNumbers[index] ?? 0}
              onChange={(patch) => updateBlock(block.id, patch)}
              onFocus={() => setFocusedId(block.id)}
              editable={!trashed}
            />
          ))}
        </View>

        {trashed ? null : (
          <Pressable onPress={() => setMenuOpen(true)} accessibilityRole="button" style={styles.addBlock}>
            <ThemedText type="reading" themeColor="textSecondary" style={{ fontStyle: 'italic' }}>
              + Add a block
            </ThemedText>
          </Pressable>
        )}
      </ScrollView>

      {trashed ? null : (
      <View
        accessibilityRole="toolbar"
        style={[
          styles.toolbar,
          { borderTopColor: theme.rule, paddingBottom: Math.max(insets.bottom, Spacing.two) },
        ]}>
        <Pressable
          onPress={() => setMenuOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Insert block"
          style={[styles.insertButton, { backgroundColor: theme.buttonBackground }]}>
          <ThemedText type="smallBold" style={{ color: theme.buttonText }}>
            + Block
          </ThemedText>
        </Pressable>
        {quickTypes.map((item) => (
          <IconButton key={item.type} icon={item.icon} label={item.label} onPress={() => convertFocused(item.type)} />
        ))}
        <IconButton icon="keyboardHide" label="Hide keyboard" onPress={Keyboard.dismiss} />
      </View>
      )}

      <ActionSheet
        visible={actionsOpen}
        onClose={() => setActionsOpen(false)}
        overline="Page"
        title={title.trim() || 'Untitled'}
        subtitle={sheetSubtitle}
        actions={[
          archived
            ? {
                label: 'Unarchive',
                description: 'Bring it back to All.',
                icon: 'unarchive',
                onPress: toggleArchived,
              }
            : {
                label: 'Archive',
                description: 'Hide it from All. It stays in Archive.',
                icon: 'archive',
                onPress: toggleArchived,
              },
          {
            label: 'Move to trash',
            description: 'You can restore it from Trash.',
            icon: 'trash',
            destructive: true,
            onPress: () => void moveToTrash(),
          },
        ]}
      />

      <Modal visible={menuOpen} transparent animationType="slide" onRequestClose={() => setMenuOpen(false)}>
        <Pressable
          style={styles.backdrop}
          onPress={() => setMenuOpen(false)}
          accessibilityRole="button"
          accessibilityLabel="Close block menu"
        />
        <View
          style={[
            styles.sheet,
            { backgroundColor: theme.background, paddingBottom: insets.bottom + Spacing.three },
          ]}>
          <ThemedText type="overline" themeColor="textSecondary" style={styles.sheetTitle}>
            Insert block
          </ThemedText>
          <Rule strong />
          <ScrollView>
            {blockTypes.map((item, index) => (
              <Pressable
                key={item.type}
                onPress={() => insertBlock(item.type)}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.option,
                  index < blockTypes.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth * 2,
                    borderBottomColor: theme.border,
                  },
                  pressed && { backgroundColor: theme.backgroundSelected },
                ]}>
                <Icon name={item.icon} size={18} color={theme.textSecondary} />
                <ThemedText type="item" style={{ fontSize: 18 }}>
                  {item.label}
                </ThemedText>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

function countWords(title: string, blocks: Block[]): number {
  return [title, ...blocks.map((block) => block.content)]
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;
}

/** "Saving…" / "Saved" / "Not saved · Retry" next to the header actions. */
function SaveIndicator({
  status,
  error,
  onRetry,
}: {
  status: SaveStatus;
  error: string | null;
  onRetry: () => Promise<void>;
}) {
  const theme = useTheme();
  if (status === 'idle') return null;

  if (status === 'error') {
    return (
      <Pressable
        onPress={() => void onRetry().catch(() => undefined)}
        accessibilityRole="button"
        accessibilityLabel={`Not saved. ${error ?? ''} Tap to retry.`}
        hitSlop={8}>
        <ThemedText type="caption" style={{ color: theme.danger }}>
          Not saved · Retry
        </ThemedText>
      </Pressable>
    );
  }

  return (
    <ThemedText type="caption" themeColor="textSecondary" accessibilityLiveRegion="polite">
      {status === 'saved' ? 'Saved' : 'Saving…'}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.gutter,
  },
  banner: {
    gap: Spacing.two,
    paddingVertical: Spacing.three,
    borderBottomWidth: 1,
  },
  bannerActions: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  content: {
    gap: 10,
    paddingHorizontal: 28,
    paddingTop: Spacing.three - Spacing.one,
    paddingBottom: Spacing.five,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  title: {
    fontFamily: Fonts.serif,
    fontSize: 36,
    lineHeight: 42,
    fontWeight: 400,
    padding: 0,
  },
  titleRule: {
    marginTop: Spacing.two,
    marginBottom: Spacing.two,
  },
  blocks: {
    gap: 14,
  },
  addBlock: {
    minHeight: TouchTarget,
    justifyContent: 'center',
    marginTop: Spacing.two,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three - Spacing.one,
    paddingTop: Spacing.two,
    borderTopWidth: 1,
  },
  insertButton: {
    height: 40,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.3)',
  },
  sheet: {
    maxHeight: '60%',
    paddingTop: Spacing.four,
    paddingHorizontal: Spacing.gutter,
  },
  sheetTitle: {
    paddingBottom: Spacing.one,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 52,
  },
});
