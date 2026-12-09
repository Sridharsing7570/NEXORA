/**
 * Launch animation: the NEXORA wordmark rises in letter by letter, a cyan→violet rule draws
 * under it, the tagline fades in, then the overlay fades out to reveal the app.
 *
 * The native splash (app.json → expo-splash-screen) is a plain screen in BRAND_BACKGROUND, so
 * hiding it under this overlay is seamless. Everything runs off one clock (`t`, in ms) on the UI
 * thread; each element derives its own phase from it.
 */

import * as SplashScreen from 'expo-splash-screen';
import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

/** Keep in sync with the expo-splash-screen backgroundColor in app.json. */
export const BRAND_BACKGROUND = '#0B1020';

const WORD = 'NEXORA';
const TAGLINE = 'Note  •  Learn  •  Connect  •  Evolve';

// Timeline (ms)
const LETTER_STAGGER = 80;
const LETTER_DURATION = 560;
const LETTERS_END = LETTER_STAGGER * (WORD.length - 1) + LETTER_DURATION;
const RULE_START = LETTERS_END - 200;
const RULE_DURATION = 480;
const TAGLINE_START = RULE_START + 180;
const TAGLINE_DURATION = 420;
const EXIT_START = TAGLINE_START + TAGLINE_DURATION + 450;
const EXIT_DURATION = 400;
const TOTAL = EXIT_START + EXIT_DURATION;

/** 0→1 progress of a segment of the timeline, eased out (cubic). */
function phase(t: number, start: number, duration: number) {
  'worklet';
  const p = Math.min(Math.max((t - start) / duration, 0), 1);
  return 1 - Math.pow(1 - p, 3);
}

export function NexoraSplash() {
  const [visible, setVisible] = useState(true);
  const reduceMotion = useReducedMotion();
  const t = useSharedValue(0);
  const started = useRef(false);

  const overlayStyle = useAnimatedStyle(() => ({
    opacity: 1 - phase(t.value, EXIT_START, EXIT_DURATION),
  }));
  const contentStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + 0.04 * phase(t.value, EXIT_START, EXIT_DURATION) }],
  }));
  const ruleStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: phase(t.value, RULE_START, RULE_DURATION) }],
  }));
  const taglineStyle = useAnimatedStyle(() => {
    const p = phase(t.value, TAGLINE_START, TAGLINE_DURATION);
    return { opacity: p, transform: [{ translateY: 6 * (1 - p) }] };
  });

  if (!visible) return null;

  const start = () => {
    // onLayout fires again on rotation or resize; run the animation once.
    if (started.current) return;
    started.current = true;
    SplashScreen.hide();
    // With reduced motion, show the finished wordmark and only fade it out.
    const from = reduceMotion ? EXIT_START : 0;
    t.value = from;
    t.value = withTiming(TOTAL, { duration: TOTAL - from, easing: Easing.linear }, (finished) => {
      'worklet';
      if (finished) scheduleOnRN(setVisible, false);
    });
  };

  return (
    <Animated.View
      style={[styles.overlay, overlayStyle]}
      onLayout={start}
      accessible
      accessibilityLabel="Nexora"
      accessibilityRole="image">
      <Animated.View style={[styles.content, contentStyle]}>
        <View style={styles.word}>
          {WORD.split('').map((letter, index) => (
            <Letter key={index} letter={letter} index={index} t={t} />
          ))}
        </View>
        <Animated.View style={[styles.rule, ruleStyle]} />
        <Animated.Text style={[styles.tagline, taglineStyle]}>{TAGLINE}</Animated.Text>
      </Animated.View>
    </Animated.View>
  );
}

function Letter({ letter, index, t }: { letter: string; index: number; t: SharedValue<number> }) {
  const style = useAnimatedStyle(() => {
    const p = phase(t.value, index * LETTER_STAGGER, LETTER_DURATION);
    return { opacity: p, transform: [{ translateY: 18 * (1 - p) }] };
  });

  return (
    <Animated.View style={style}>
      <Text style={styles.letter}>{letter}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: BRAND_BACKGROUND,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
  },
  content: {
    alignItems: 'center',
  },
  word: {
    flexDirection: 'row',
  },
  letter: {
    color: '#F4F6FB',
    fontSize: 46,
    fontWeight: '700',
    letterSpacing: 4,
    textShadowColor: 'rgba(120, 140, 255, 0.45)',
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 14,
  },
  rule: {
    alignSelf: 'stretch',
    height: 2,
    marginTop: 10,
    borderRadius: 1,
    transformOrigin: 'left',
    experimental_backgroundImage: 'linear-gradient(90deg, #3FD4F5, #6C7BFF, #B26BFF)',
  },
  tagline: {
    marginTop: 14,
    color: '#A9B1C7',
    fontSize: 13,
    letterSpacing: 0.6,
  },
});
