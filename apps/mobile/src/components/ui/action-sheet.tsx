import { Modal, Pressable, StyleSheet, View } from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Rule } from '@/components/ui/primitives';
import { Fonts, MaxContentWidth, Radius, Spacing, TouchTarget } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

export type SheetAction = {
  label: string;
  /** One line under the label saying what will happen. */
  description?: string;
  icon: IconName;
  /** Red, for actions that remove something. */
  destructive?: boolean;
  onPress: () => void;
};

type ActionSheetProps = {
  visible: boolean;
  onClose: () => void;
  /** Small caps label above the title, e.g. "Page". */
  overline?: string;
  title: string;
  subtitle?: string;
  actions: SheetAction[];
};

/**
 * Bottom sheet of actions in the editorial style: paper ground, a strong ink rule, ruled rows
 * and a full-width Cancel. Pressing an action closes the sheet first, then runs it.
 */
export function ActionSheet({ visible, onClose, overline, title, subtitle, actions }: ActionSheetProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <Pressable
        style={styles.backdrop}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close menu"
      />
      <Animated.View
        entering={SlideInDown.duration(260)}
        accessibilityViewIsModal
        style={[
          styles.sheet,
          {
            backgroundColor: theme.background,
            borderTopColor: theme.rule,
            paddingBottom: Math.max(insets.bottom, Spacing.three) + Spacing.two,
          },
        ]}>
        <View style={styles.inner}>
          <View style={[styles.handle, { backgroundColor: theme.leader }]} />

          <View style={styles.header}>
            {overline ? (
              <ThemedText type="overline" themeColor="textSecondary">
                {overline}
              </ThemedText>
            ) : null}
            <ThemedText numberOfLines={2} style={[styles.title, { color: theme.text }]}>
              {title}
            </ThemedText>
            {subtitle ? (
              <ThemedText type="caption" themeColor="textSecondary">
                {subtitle}
              </ThemedText>
            ) : null}
          </View>

          <Rule strong />

          {actions.map((action, index) => {
            const color = action.destructive ? theme.danger : theme.text;
            return (
              <Pressable
                key={action.label}
                onPress={() => {
                  onClose();
                  action.onPress();
                }}
                accessibilityRole="button"
                accessibilityLabel={action.label}
                accessibilityHint={action.description}
                style={({ pressed }) => [
                  styles.action,
                  index < actions.length - 1 && {
                    borderBottomWidth: StyleSheet.hairlineWidth * 2,
                    borderBottomColor: theme.border,
                  },
                  pressed && { backgroundColor: theme.backgroundSelected },
                ]}>
                <View style={[styles.iconWell, { borderColor: action.destructive ? theme.danger : theme.border }]}>
                  <Icon name={action.icon} size={18} color={color} />
                </View>
                <View style={styles.actionText}>
                  <ThemedText type="item" style={{ color, fontSize: 18, lineHeight: 23 }}>
                    {action.label}
                  </ThemedText>
                  {action.description ? (
                    <ThemedText type="caption" themeColor="textSecondary">
                      {action.description}
                    </ThemedText>
                  ) : null}
                </View>
              </Pressable>
            );
          })}

          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.cancel,
              { borderColor: theme.text },
              pressed && { backgroundColor: theme.backgroundSelected },
            ]}>
            <ThemedText type="smallBold">Cancel</ThemedText>
          </Pressable>
        </View>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.32)',
  },
  sheet: {
    borderTopWidth: 1,
    paddingHorizontal: Spacing.gutter,
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginTop: Spacing.two,
  },
  header: {
    gap: Spacing.one,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.three,
  },
  title: {
    fontFamily: Fonts.serif,
    fontSize: 24,
    lineHeight: 30,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 64,
    paddingVertical: Spacing.two,
  },
  iconWell: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: {
    flex: 1,
    gap: 2,
  },
  cancel: {
    minHeight: TouchTarget,
    marginTop: Spacing.three,
    borderWidth: 1,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
