import type { NoteSummary } from '@repo/api/notes/notes.schemas';
import { useRouter } from 'expo-router';
import { Fragment, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { FloatingAction, Screen } from '@/components/screen';
import { ThemedText } from '@/components/themed-text';
import { EmptyState, PillButton, Rule, SectionLabel, TextTabs } from '@/components/ui/primitives';
import { Spacing } from '@/constants/theme';
import { useNotes, type NotesView } from '@/hooks/use-notes';
import { useTheme } from '@/hooks/use-theme';
import { editedLabel } from '@/lib/notes';

type Filter = 'all' | 'favorites' | 'archive' | 'trash';

const filters = [
  { value: 'all', label: 'All' },
  { value: 'favorites', label: 'Favorites' },
  { value: 'archive', label: 'Archive' },
  { value: 'trash', label: 'Trash' },
] as const;

const emptyMessages: Record<Filter, { title: string; message: string }> = {
  all: { title: 'No pages yet', message: 'Tap New page to write your first note.' },
  favorites: { title: 'No favorites', message: 'Star a page to keep it one tap away.' },
  archive: {
    title: 'Archive is empty',
    message: 'Archive pages you want to keep but no longer need every day.',
  },
  trash: { title: 'Trash is empty', message: 'Deleted pages stay here until you restore them or delete them forever.' },
};

const views: Record<Filter, NotesView> = {
  all: 'active',
  favorites: 'favorites',
  archive: 'archived',
  trash: 'trash',
};

export default function NotesScreen() {
  const router = useRouter();
  const theme = useTheme();
  const [filter, setFilter] = useState<Filter>('all');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const notes = useNotes(views[filter]);

  const ids = new Set(notes.items.map((note) => note.id));
  // In "All", show the page tree; other filters are flat lists. A sub-page whose parent is not
  // in the list (e.g. not loaded yet) is shown at the top level so it is never hidden.
  const roots =
    filter === 'all'
      ? notes.items.filter((note) => !note.parentId || !ids.has(note.parentId))
      : notes.items;
  const childrenOf = (id: string) => notes.items.filter((note) => note.parentId === id);

  const toggle = (id: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const open = (id: string) => router.push(`/page/${id}`);

  return (
    <Screen fab={<FloatingAction label="New page" onPress={() => router.push('/page/new')} />}>
      <View style={styles.titleRow}>
        <ThemedText type="display" accessibilityRole="header">
          Notes
        </ThemedText>
        {notes.status === 'ready' && filter === 'all' ? (
          <ThemedText type="small" themeColor="textSecondary" style={{ paddingBottom: Spacing.two }}>
            {notes.items.length}
            {notes.nextCursor ? '+' : ''} pages
          </ThemedText>
        ) : null}
      </View>

      <View style={{ marginTop: 18 }}>
        <TextTabs label="Filter" options={filters} value={filter} onChange={setFilter} />
      </View>

      <View style={styles.section}>
        <SectionLabel ruled>Pages</SectionLabel>
        {notes.status === 'loading' ? (
          <ActivityIndicator color={theme.textSecondary} style={styles.loading} />
        ) : notes.status === 'error' ? (
          <View style={styles.error}>
            <EmptyState title="Could not load notes" message={notes.error ?? ''} />
            <PillButton label="Try again" onPress={() => void notes.retry()} />
          </View>
        ) : roots.length === 0 ? (
          <EmptyState {...emptyMessages[filter]} />
        ) : (
          roots.map((note) => {
            const children = filter === 'all' ? childrenOf(note.id) : [];
            const isOpen = expanded.has(note.id);
            return (
              <Fragment key={note.id}>
                <PageRow
                  note={note}
                  childCount={children.length}
                  expanded={isOpen}
                  onToggle={children.length > 0 ? () => toggle(note.id) : undefined}
                  onOpen={() => open(note.id)}
                />
                {isOpen
                  ? children.map((child) => (
                      <PageRow key={child.id} note={child} nested onOpen={() => open(child.id)} />
                    ))
                  : null}
              </Fragment>
            );
          })
        )}
        {notes.status === 'ready' && notes.nextCursor ? (
          <View style={styles.more}>
            <PillButton
              label="Load more"
              filled={false}
              loading={notes.loadingMore}
              onPress={() => void notes.loadMore()}
            />
          </View>
        ) : null}
      </View>
    </Screen>
  );
}

function PageRow({
  note,
  nested = false,
  childCount = 0,
  expanded = false,
  onToggle,
  onOpen,
}: {
  note: NoteSummary;
  nested?: boolean;
  childCount?: number;
  expanded?: boolean;
  onToggle?: () => void;
  onOpen: () => void;
}) {
  const theme = useTheme();
  const title = note.title.trim() || 'Untitled';
  const when = note.deletedAt ? `Deleted ${editedLabel(note.deletedAt)}` : `Edited ${editedLabel(note.updatedAt)}`;

  return (
    <View>
      <View style={styles.pageRow}>
        {!nested ? (
          onToggle ? (
            <Pressable
              onPress={onToggle}
              accessibilityRole="button"
              accessibilityLabel={`${expanded ? 'Collapse' : 'Expand'} ${title}`}
              accessibilityState={{ expanded }}
              style={styles.disclosure}>
              <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={14} color={theme.textSecondary} />
            </Pressable>
          ) : (
            <View style={styles.disclosure} />
          )
        ) : null}
        <Pressable
          onPress={onOpen}
          accessibilityRole="button"
          style={({ pressed }) => [styles.pageMain, nested && styles.nested, pressed && { opacity: 0.6 }]}>
          <ThemedText type="item" style={nested && { fontSize: 17, lineHeight: 22 }}>
            {note.icon ? `${note.icon} ` : ''}
            {title}
            {note.favorite ? (
              <ThemedText type="small" style={{ color: theme.accent }} accessibilityLabel="Favorite">
                {'  ★'}
              </ThemedText>
            ) : null}
          </ThemedText>
          <ThemedText type="caption" themeColor="textSecondary">
            {childCount > 0 ? `${childCount} sub-pages · ` : ''}
            {when}
          </ThemedText>
        </Pressable>
      </View>
      <Rule />
    </View>
  );
}

const styles = StyleSheet.create({
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  section: {
    paddingTop: Spacing.four,
  },
  loading: {
    paddingVertical: Spacing.five,
  },
  error: {
    gap: Spacing.three,
    alignItems: 'flex-start',
  },
  more: {
    alignItems: 'center',
    paddingTop: Spacing.three,
  },
  pageRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  disclosure: {
    width: 28,
    height: 52,
    marginLeft: -6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pageMain: {
    flex: 1,
    gap: 2,
    paddingVertical: 12,
  },
  nested: {
    paddingLeft: 30,
  },
});
