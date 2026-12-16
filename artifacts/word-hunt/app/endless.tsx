import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
} from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { useNavigation, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Screen, SoftButton } from '@/components/GameUI';
import EndlessCompletion from '@/components/EndlessCompletion';
import { useColors } from '@/hooks/useColors';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import { ENDLESS_DICTIONARY } from '@/game/endlessDictionary';
import {
  createInitialEndlessSession,
  EMPTY_ENDLESS_STATS,
  type EndlessSession,
  type EndlessSessionResult,
  type EndlessSessionStats,
} from '@/game/endlessSession';
import { generateEndlessReplacement } from '@/game/endlessReplacementGenerator';
import { generateEndlessShuffleBoard } from '@/game/endlessShuffle';
import type { EndlessCell } from '@/game/endlessWordFinder';
import { gridCellFromPoint, lineCells, type GridBounds } from '@/game/puzzle';
import { responsiveGridSize } from '@/game/responsiveGridLayout';
import { playSound } from '@/services/audio';
import { trackAnalyticsEvent } from '@/services/analytics';
import { createSessionCreditReward } from '@/services/rewardedBenefits';
import type { RewardedUiStatus } from '@/hooks/useRewardedAd';

const BACKGROUND = require('../assets/images/backgrounds/mode-selection-background.png');
const BOARD_SIZE = 8;
const INITIAL_HINT_CREDITS = 3;
const INITIAL_SHUFFLE_CREDITS = 1;
const HINT_PREVIEW_MS = 1800;
const ENDLESS_HEADER_HEIGHT = 44;
const ENDLESS_BOTTOM_PADDING = 10;

function WebScrollableContent({ children, onScroll }: { children: React.ReactNode; onScroll: () => void }) {
  return Platform.OS === 'web'
    ? <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ flexGrow: 1 }}
      showsVerticalScrollIndicator
      scrollEventThrottle={16}
      onScroll={onScroll}
    >{children}</ScrollView>
    : <>{children}</>;
}

function cellKey(cell: EndlessCell): string {
  return `${cell.row}-${cell.col}`;
}

const GridCell = memo(function GridCell({
  letter,
  selected,
  hinted,
  replacing,
  newlyAdded,
  backgroundColor,
  hintBackgroundColor,
  borderColor,
  hintBorderColor,
  letterColor,
  selectedLetterColor,
}: {
  letter: string;
  selected: boolean;
  hinted: boolean;
  replacing: boolean;
  newlyAdded: boolean;
  backgroundColor: string;
  hintBackgroundColor: string;
  borderColor: string;
  hintBorderColor: string;
  letterColor: string;
  selectedLetterColor: string;
}) {
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    opacity.stopAnimation();
    if (selected && replacing) {
      Animated.timing(opacity, {
        toValue: 0,
        duration: 140,
        useNativeDriver: true,
      }).start();
      return;
    }
    if (newlyAdded) {
      opacity.setValue(0);
      Animated.timing(opacity, {
        toValue: 1,
        duration: 190,
        useNativeDriver: true,
      }).start();
      return;
    }
    opacity.setValue(1);
  }, [newlyAdded, opacity, replacing, selected]);

  return <Animated.View style={[
    styles.cell,
    {
      opacity,
      backgroundColor: selected ? backgroundColor : hinted ? hintBackgroundColor : undefined,
      borderColor: selected ? backgroundColor : hinted ? hintBorderColor : borderColor,
    },
  ]}>
    <Text style={[styles.letter, { color: selected ? selectedLetterColor : letterColor }]}>{letter}</Text>
  </Animated.View>;
});

const EndlessGrid = memo(function EndlessGrid({
  grid,
  selectedCells,
  hintedCells,
  replacing,
  newlyAdded,
  gridContentRef,
  onLayout,
  panHandlers,
}: {
  grid: string[][];
  selectedCells: EndlessCell[];
  hintedCells: EndlessCell[];
  replacing: boolean;
  newlyAdded: ReadonlySet<string>;
  gridContentRef: React.RefObject<View | null>;
  onLayout: () => void;
  panHandlers: ReturnType<typeof PanResponder.create>['panHandlers'];
}) {
  const colors = useColors();
  const selected = useMemo(() => new Set(selectedCells.map(cellKey)), [selectedCells]);
  const hinted = useMemo(() => new Set(hintedCells.map(cellKey)), [hintedCells]);

  return <View
    ref={gridContentRef}
    style={Platform.OS === 'web' ? [styles.gridContent, styles.webGridContent] : styles.gridContent}
    onLayout={onLayout}
    {...panHandlers}
  >
    {grid.map((row, rowIndex) => <View key={rowIndex} style={styles.gridRow}>
      {row.map((letter, colIndex) => {
        const key = `${rowIndex}-${colIndex}`;
        return <GridCell
          key={colIndex}
          letter={letter}
          selected={selected.has(key)}
          hinted={hinted.has(key)}
          replacing={replacing}
          newlyAdded={newlyAdded.has(key)}
          backgroundColor={colors.primary}
          hintBackgroundColor={colors.accent}
          borderColor={colors.border}
          hintBorderColor={colors.primary}
          letterColor={colors.foreground}
          selectedLetterColor={colors.primaryForeground}
        />;
      })}
    </View>)}
  </View>;
});

function EndlessRewardButton({
  label,
  reward,
  status,
  loading,
  disabled,
  testID,
  onPress,
  colors,
}: {
  label: string;
  reward: string;
  status: RewardedUiStatus;
  loading: boolean;
  disabled: boolean;
  testID: string;
  onPress: () => void;
  colors: ReturnType<typeof useColors>;
}) {
  const detail = status === 'pending' || loading
    ? 'Loading…'
    : status === 'earned'
      ? 'Added'
      : status === 'closed'
        ? 'No reward'
        : status === 'unavailable'
          ? 'Unavailable'
          : status === 'failed'
            ? 'Not added'
            : reward;
  const detailColor = status === 'unavailable' || status === 'failed' || status === 'closed'
    ? colors.warning
    : status === 'earned' ? colors.success : colors.mutedForeground;

  return <Pressable
    accessible
    accessibilityRole="button"
    accessibilityLabel={`${label}. Watch a rewarded ad to add ${reward} to this Endless Hunt session.`}
    accessibilityState={{ disabled }}
    accessibilityLiveRegion="polite"
    disabled={disabled}
    testID={testID}
    onPress={onPress}
    style={({ pressed }) => [
      styles.creditAction,
      {
        backgroundColor: colors.card,
        borderColor: colors.border,
        opacity: disabled ? 0.55 : pressed ? 0.76 : 1,
      },
    ]}
  >
    <Text numberOfLines={1} style={[styles.creditActionTitle, { color: colors.foreground }]}>{label}</Text>
    <Text numberOfLines={1} style={[styles.creditActionDetail, { color: detailColor }]}>{detail}</Text>
  </Pressable>;
}

export default function EndlessScreen() {
  const router = useRouter();
  const navigation = useNavigation();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const hintAd = useRewardedAd('endless-hints');
  const shuffleAd = useRewardedAd('endless-shuffle');
  const { width, height } = useWindowDimensions();
  const topInset = Platform.OS === 'web' ? Math.max(67, insets.top) : insets.top;
  const bottomInset = Platform.OS === 'web' ? Math.max(34, insets.bottom) : insets.bottom;
  const boardSize = responsiveGridSize({
    width,
    height,
    top: topInset,
    bottom: bottomInset,
    horizontalPadding: 32,
    maxWidth: 400,
    heightReserve: width > height ? 232 : 266,
    webMaxHeight: height - topInset - bottomInset - ENDLESS_HEADER_HEIGHT - ENDLESS_BOTTOM_PADDING,
    gridSize: BOARD_SIZE,
    isWeb: Platform.OS === 'web',
  });

  const [ready, setReady] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [sessionStats, setSessionStats] = useState<EndlessSessionStats>(EMPTY_ENDLESS_STATS);
  const [grid, setGrid] = useState<string[][]>([]);
  const [selectedCells, setSelectedCells] = useState<EndlessCell[]>([]);
  const [hintedCells, setHintedCells] = useState<EndlessCell[]>([]);
  const [hintCredits, setHintCredits] = useState(INITIAL_HINT_CREDITS);
  const [shuffleCredits, setShuffleCredits] = useState(INITIAL_SHUFFLE_CREDITS);
  const [replacing, setReplacing] = useState(false);
  const [shuffling, setShuffling] = useState(false);
  const [newlyAdded, setNewlyAdded] = useState<Set<string>>(new Set());
  const [feedback, setFeedback] = useState<{ text: string; accepted: boolean } | null>(null);
  const [results, setResults] = useState<EndlessSessionResult | null>(null);

  const sessionRef = useRef<EndlessSession | null>(null);
  const analyticsSessionStartedAt = useRef<number | null>(null);
  const analyticsSessionEnded = useRef(false);
  const selectedCellsRef = useRef<EndlessCell[]>([]);
  const hintCreditsRef = useRef(INITIAL_HINT_CREDITS);
  const shuffleCreditsRef = useRef(INITIAL_SHUFFLE_CREDITS);
  const replacingRef = useRef(false);
  const finishedRef = useRef(false);
  const hintActiveRef = useRef(false);
  const rewardActionActiveRef = useRef(false);
  const mountedRef = useRef(true);
  const gridBoundsRef = useRef<GridBounds | null>(null);
  const gridContentRef = useRef<View>(null);
  const measurementVersion = useRef(0);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cellAnimationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    const timer = setTimeout(() => {
      try {
        const initial = createInitialEndlessSession(ENDLESS_DICTIONARY);
        sessionRef.current = initial.session;
        analyticsSessionStartedAt.current = Date.now();
        trackAnalyticsEvent('endless_session_started', {});
        setGrid(initial.session.board);
        setSessionStats(initial.session.stats);
        setReady(true);
      } catch (error) {
        setSetupError(error instanceof Error ? error.message : 'The board could not be created.');
      }
    }, 0);
    return () => {
      mountedRef.current = false;
      clearTimeout(timer);
      if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
      if (cellAnimationTimer.current) clearTimeout(cellAnimationTimer.current);
      if (hintTimer.current) clearTimeout(hintTimer.current);
    };
  }, []);

  const refreshGridBounds = useCallback(() => {
    const version = ++measurementVersion.current;
    gridBoundsRef.current = null;
    gridContentRef.current?.measureInWindow((x, y, measuredWidth, measuredHeight) => {
      if (version === measurementVersion.current && measuredWidth > 0 && measuredHeight > 0) {
        gridBoundsRef.current = { x, y, width: measuredWidth, height: measuredHeight };
      }
    });
  }, []);

  const clearHint = useCallback(() => {
    if (hintTimer.current) clearTimeout(hintTimer.current);
    hintTimer.current = null;
    hintActiveRef.current = false;
    setHintedCells([]);
  }, []);

  const recordSessionEnd = useCallback((durationSeconds?: number) => {
    if (!sessionRef.current || analyticsSessionEnded.current) return;
    analyticsSessionEnded.current = true;
    const elapsed = analyticsSessionStartedAt.current === null
      ? 0
      : Math.floor((Date.now() - analyticsSessionStartedAt.current) / 1000);
    trackAnalyticsEvent('endless_session_ended', {
      duration_seconds: Math.max(0, Math.min(86_400, durationSeconds ?? elapsed)),
    });
  }, []);

  const finishSession = useCallback(() => {
    const session = sessionRef.current;
    if (!session || finishedRef.current) return;
    finishedRef.current = true;
    clearHint();
    selectedCellsRef.current = [];
    setSelectedCells([]);
    const result = session.end();
    recordSessionEnd(result.durationSeconds);
    setResults(result);
  }, [clearHint, recordSessionEnd]);

  useEffect(
    () => navigation.addListener('beforeRemove', () => recordSessionEnd()),
    [navigation, recordSessionEnd],
  );

  const cellFromEvent = useCallback((event: GestureResponderEvent): EndlessCell | null => {
    if (replacingRef.current || finishedRef.current || rewardActionActiveRef.current) return null;
    const bounds = gridBoundsRef.current;
    if (!bounds) return null;
    const { pageX, pageY } = event.nativeEvent;
    return gridCellFromPoint(
      Platform.OS === 'web' ? pageX - window.scrollX : pageX,
      Platform.OS === 'web' ? pageY - window.scrollY : pageY,
      bounds,
      BOARD_SIZE,
    );
  }, []);

  const grantSelection = useCallback((cell: EndlessCell | null) => {
    if (!cell || replacingRef.current || finishedRef.current || rewardActionActiveRef.current) return;
    clearHint();
    selectedCellsRef.current = [cell];
    setSelectedCells([cell]);
    playSound('drag');
  }, [clearHint]);

  const updateSelection = useCallback((cell: EndlessCell | null) => {
    const current = selectedCellsRef.current;
    const start = current[0];
    if (!cell || !start || replacingRef.current || finishedRef.current || rewardActionActiveRef.current) return;
    const last = current[current.length - 1];
    if (last.row === cell.row && last.col === cell.col) return;
    const next = lineCells(start, cell, BOARD_SIZE);
    if (!next.length) return;
    const unchanged = next.length === current.length
      && next.every((item, index) => item.row === current[index].row && item.col === current[index].col);
    if (unchanged) return;
    const newCount = next.filter((item) => !current.some((old) => old.row === item.row && old.col === item.col)).length;
    selectedCellsRef.current = next;
    setSelectedCells(next);
    for (let index = 0; index < newCount; index += 1) playSound('drag');
  }, []);

  const showFeedback = useCallback((text: string, accepted = false) => {
    if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
    setFeedback({ text, accepted });
    feedbackTimer.current = setTimeout(() => {
      if (mountedRef.current) setFeedback(null);
      feedbackTimer.current = null;
    }, accepted ? 1100 : 1300);
  }, []);

  const useHint = useCallback(() => {
    if (
      !ready
      || replacingRef.current
      || finishedRef.current
      || rewardActionActiveRef.current
      || hintActiveRef.current
    ) return;
    const session = sessionRef.current;
    if (!session) return;
    if (hintCreditsRef.current <= 0) {
      showFeedback('No hints left. Earn more with Hints+.');
      return;
    }

    const hint = session.findHint(ENDLESS_DICTIONARY);
    if (!hint) {
      showFeedback('No undiscovered words to hint right now.');
      return;
    }

    hintCreditsRef.current -= 1;
    setHintCredits(hintCreditsRef.current);
    hintActiveRef.current = true;
    setHintedCells(hint.cells);
    if (hintTimer.current) clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => {
      if (mountedRef.current) {
        hintActiveRef.current = false;
        setHintedCells([]);
      }
      hintTimer.current = null;
    }, HINT_PREVIEW_MS);
    showFeedback('Follow the highlighted letters.', true);
    trackAnalyticsEvent('hint_used', { game_mode: 'endless' });
    playSound('tap');
  }, [ready, showFeedback]);

  const shuffleBoard = useCallback(async () => {
    if (
      !ready
      || replacingRef.current
      || finishedRef.current
      || rewardActionActiveRef.current
    ) return;
    if (shuffleCreditsRef.current <= 0) {
      showFeedback('No shuffles left. Earn one with Shuffle+.');
      return;
    }
    const session = sessionRef.current;
    if (!session) return;

    replacingRef.current = true;
    setReplacing(true);
    setShuffling(true);
    playSound('tap');
    try {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (!mountedRef.current || finishedRef.current || sessionRef.current !== session) return;
      const nextBoard = generateEndlessShuffleBoard(ENDLESS_DICTIONARY, {
        random: Math.random,
        recentWords: session.getRecentWords(),
        currentGrid: session.board,
      });
      if (!session.replaceBoard(nextBoard.grid)) {
        throw new Error('The Endless Hunt session is no longer active.');
      }

      shuffleCreditsRef.current -= 1;
      setShuffleCredits(shuffleCreditsRef.current);
      trackAnalyticsEvent('shuffle_used', {});
      setGrid(session.board);
      setSelectedCells([]);
      selectedCellsRef.current = [];
      clearHint();
      setNewlyAdded(new Set(
        nextBoard.grid.flatMap((row, rowIndex) => row.map((_, colIndex) => `${rowIndex}-${colIndex}`)),
      ));
      if (cellAnimationTimer.current) clearTimeout(cellAnimationTimer.current);
      cellAnimationTimer.current = setTimeout(() => {
        if (mountedRef.current) setNewlyAdded(new Set());
        cellAnimationTimer.current = null;
      }, 300);
      showFeedback(`Board shuffled · ${nextBoard.availableWordCount} words ready.`, true);
    } catch (error) {
      if (mountedRef.current) showFeedback('The board could not be shuffled. Try again.');
      console.warn('[Endless Hunt] Shuffle failed; the board and credit were kept unchanged.', error);
    } finally {
      replacingRef.current = false;
      if (mountedRef.current) {
        setReplacing(false);
        setShuffling(false);
      }
    }
  }, [clearHint, ready, showFeedback]);

  const runRewardedCredit = useCallback(async (kind: 'hints' | 'shuffle') => {
    const session = sessionRef.current;
    if (
      !session
      || !mountedRef.current
      || finishedRef.current
      || replacingRef.current
      || rewardActionActiveRef.current
    ) return;
    const ad = kind === 'hints' ? hintAd : shuffleAd;
    if (ad.pending || ad.loading) return;

    const amount = kind === 'hints' ? 3 : 1;
    const grant = createSessionCreditReward(
      session,
      () => mountedRef.current && !finishedRef.current ? sessionRef.current : null,
      (credits) => {
        if (kind === 'hints') {
          hintCreditsRef.current += credits;
          setHintCredits(hintCreditsRef.current);
        } else {
          shuffleCreditsRef.current += credits;
          setShuffleCredits(shuffleCreditsRef.current);
        }
      },
      amount,
    );
    rewardActionActiveRef.current = true;
    playSound('tap');
    try {
      const result = await ad.watch(grant);
      if (!mountedRef.current) return;
      if (result === 'earned') {
        showFeedback(`+${amount} ${kind} added.`, true);
      } else if (result === 'unavailable' || result === null) {
        showFeedback('Rewarded ads are unavailable here.');
      } else if (result === 'save-failed') {
        showFeedback('The reward could not be added. Try again.');
      } else if (result === 'cancelled') {
        showFeedback('The session ended. No credits were added.');
      } else {
        showFeedback('No reward earned. No credits were added.');
      }
    } finally {
      rewardActionActiveRef.current = false;
    }
  }, [
    hintAd.loading,
    hintAd.pending,
    hintAd.watch,
    shuffleAd.loading,
    shuffleAd.pending,
    shuffleAd.watch,
    showFeedback,
  ]);

  const endSelection = useCallback(async (cancelled = false) => {
    const selection = selectedCellsRef.current;
    if (replacingRef.current || finishedRef.current || rewardActionActiveRef.current) return;
    selectedCellsRef.current = [];
    if (!selection.length) {
      setSelectedCells([]);
      return;
    }
    if (cancelled) {
      setSelectedCells([]);
      return;
    }

    const session = sessionRef.current;
    if (!session) {
      setSelectedCells([]);
      return;
    }

    const pending = session.submitSelection(
      selection,
      ENDLESS_DICTIONARY,
      async (board, cells, dictionary, recentWords) => {
        // Let React paint the replacement lock and selected-cell fade first.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        return generateEndlessReplacement(board, cells, dictionary, {
          random: Math.random,
          maxAttempts: 24,
          minimumAvailableWords: 1,
          maxWordLength: 8,
          recentWords,
        });
      },
    );

    if (session.isReplacing) {
      replacingRef.current = true;
      setReplacing(true);
    }

    try {
      const outcome = await pending;
      if (!mountedRef.current) return;
      if (outcome.status === 'accepted') {
        setGrid(session.board);
        setSessionStats(outcome.stats);
        setSelectedCells([]);
        const keys = new Set(selection.map(cellKey));
        setNewlyAdded(keys);
        if (cellAnimationTimer.current) clearTimeout(cellAnimationTimer.current);
        cellAnimationTimer.current = setTimeout(() => {
          if (mountedRef.current) setNewlyAdded(new Set());
          cellAnimationTimer.current = null;
        }, 300);
        showFeedback(`+${outcome.points} · ${outcome.word}`, true);
        playSound('correct');
      } else {
        setSelectedCells([]);
        if (outcome.status === 'duplicate') showFeedback('Already found that word.');
        else if (outcome.status === 'invalid') showFeedback('That is not in the word list.');
        if (selection.length >= 2 && outcome.status !== 'busy') playSound('wrong');
      }
    } catch (error) {
      if (mountedRef.current) {
        setSelectedCells([]);
        showFeedback('The grid could not be refreshed. Try another word.');
        console.warn('[Endless Hunt] Replacement failed; the board was kept unchanged.', error);
      }
    } finally {
      replacingRef.current = false;
      if (mountedRef.current) setReplacing(false);
    }
  }, [showFeedback]);

  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => ready && !replacingRef.current && !finishedRef.current,
    onMoveShouldSetPanResponder: () => ready && !replacingRef.current && !finishedRef.current,
    onPanResponderGrant: (event) => grantSelection(cellFromEvent(event)),
    onPanResponderMove: (event) => updateSelection(cellFromEvent(event)),
    onPanResponderRelease: () => { void endSelection(false); },
    onPanResponderTerminate: () => { void endSelection(true); },
  }), [cellFromEvent, endSelection, grantSelection, ready, updateSelection]);

  const endSession = useCallback(() => {
    if (replacingRef.current || finishedRef.current) return;
    finishSession();
    playSound('tap');
  }, [finishSession]);

  const returnToHome = useCallback(() => {
    playSound('tap');
    recordSessionEnd();
    router.replace('/');
  }, [recordSessionEnd, router]);

  if (results) {
    return <EndlessCompletion result={results} onHome={returnToHome} />;
  }

  if (!ready) {
    return <Screen style={{ ...styles.screen, ...styles.loadingScreen, paddingTop: topInset, paddingBottom: bottomInset + 12 }}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Image source={BACKGROUND} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} accessible={false} />
      </View>
      {setupError
        ? <>
          <Text style={[styles.errorText, { color: colors.foreground }]}>{setupError}</Text>
          <SoftButton onPress={returnToHome}>HOME</SoftButton>
        </>
        : <Text style={[styles.loadingText, { color: colors.foreground }]}>Preparing your board…</Text>}
    </Screen>;
  }

  return <Screen style={{ ...styles.screen, paddingTop: topInset, paddingBottom: bottomInset + 10 }}>
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="endless-background">
      <Image source={BACKGROUND} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} accessible={false} />
    </View>
    <View style={styles.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back to Home"
        testID="endless-back-button"
        onPress={returnToHome}
        style={({ pressed }) => [styles.backButton, { opacity: pressed ? 0.65 : 1 }]}
      >
        <Feather name="arrow-left" size={22} color={colors.foreground} />
      </Pressable>
      <Text style={[styles.title, { color: colors.foreground }]}>ENDLESS HUNT</Text>
      <View style={styles.headerSpacer} />
    </View>

    <WebScrollableContent onScroll={refreshGridBounds}>
    <View style={styles.metaRow}>
      <View style={styles.stat}>
        <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>SCORE</Text>
        <Text style={[styles.statValue, { color: colors.foreground }]} testID="endless-score">{sessionStats.score}</Text>
      </View>
      <View style={styles.stat}>
        <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>WORDS</Text>
        <Text style={[styles.statValue, { color: colors.foreground }]} testID="endless-word-count">{sessionStats.wordsDiscovered}</Text>
      </View>
      <View style={[styles.latestStat, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>LATEST WORD</Text>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}
          style={[styles.latestWord, { color: colors.foreground }]} testID="endless-latest-word">
          {sessionStats.latestWord || '—'}
        </Text>
      </View>
    </View>

    <Text style={[styles.instruction, { color: colors.mutedForeground }]}>
      Find a word in any straight line.
    </Text>

    <View style={[styles.gridActionRow, Platform.OS === 'web' ? styles.webNoShrink : undefined, { width: boardSize }]}>
      <Pressable
        accessible
        accessibilityRole="button"
        accessibilityLabel={`${shuffleCredits} shuffle ${shuffleCredits === 1 ? 'credit' : 'credits'}`}
        accessibilityState={{ disabled: replacing }}
        disabled={replacing}
        testID="endless-shuffle-button"
        onPress={() => { void shuffleBoard(); }}
        style={({ pressed }) => [styles.gridUtilityButton, { opacity: replacing ? 0.45 : pressed ? 0.65 : 1 }]}
      >
        <Feather name="shuffle" size={16} color={colors.foreground} />
        <Text style={[styles.gridUtilityCount, { color: colors.foreground }]} testID="endless-shuffle-count">
          {shuffleCredits}
        </Text>
      </Pressable>
      <Pressable
        accessible
        accessibilityRole="button"
        accessibilityLabel={`${hintCredits} ${hintCredits === 1 ? 'hint' : 'hints'}`}
        accessibilityState={{ disabled: replacing || hintedCells.length > 0 }}
        disabled={replacing || hintedCells.length > 0}
        testID="endless-hint-button"
        onPress={useHint}
        style={({ pressed }) => [styles.gridUtilityButton, {
          opacity: replacing || hintedCells.length > 0 ? 0.45 : pressed ? 0.65 : 1,
        }]}
      >
        <Feather name="zap" size={16} color={colors.primary} />
        <Text style={[styles.gridUtilityCount, { color: colors.foreground }]} testID="endless-hint-count">
          {hintCredits}
        </Text>
      </Pressable>
    </View>

    <View style={[styles.gridFrame, Platform.OS === 'web' ? styles.webNoShrink : undefined, {
      width: boardSize,
      borderColor: colors.border,
      backgroundColor: colors.card,
    }]} testID="endless-grid">
      <EndlessGrid
        grid={grid}
        selectedCells={selectedCells}
        hintedCells={hintedCells}
        replacing={replacing}
        newlyAdded={newlyAdded}
        gridContentRef={gridContentRef}
        onLayout={refreshGridBounds}
        panHandlers={panResponder.panHandlers}
      />
    </View>

    <View style={styles.feedbackSlot} accessibilityLiveRegion="polite" testID="endless-feedback">
      {replacing
        ? <Text style={[styles.feedbackText, { color: colors.mutedForeground }]}>
          {shuffling ? 'Shuffling the board…' : 'Replacing letters…'}
        </Text>
        : feedback && <Text style={[
          styles.feedbackText,
          { color: feedback.accepted ? colors.success : colors.warning },
        ]}>{feedback.text}</Text>}
    </View>

    <View style={styles.bottomActions}>
      <EndlessRewardButton
        label="Hints+"
        reward="+3 hints"
        status={hintAd.status}
        loading={hintAd.loading}
        disabled={replacing || hintAd.pending || shuffleAd.pending || hintAd.loading || shuffleAd.loading}
        testID="endless-hints-reward-button"
        onPress={() => { void runRewardedCredit('hints'); }}
        colors={colors}
      />
      <SoftButton
        onPress={endSession}
        disabled={replacing}
        accessibilityRole="button"
        accessibilityLabel="End Endless Hunt session"
        accessibilityState={{ disabled: replacing }}
        testID="endless-end-session"
        style={styles.endButton}
      >
        END SESSION
      </SoftButton>
      <EndlessRewardButton
        label="Shuffle+"
        reward="+1 shuffle"
        status={shuffleAd.status}
        loading={shuffleAd.loading}
        disabled={replacing || hintAd.pending || shuffleAd.pending || hintAd.loading || shuffleAd.loading}
        testID="endless-shuffle-reward-button"
        onPress={() => { void runRewardedCredit('shuffle'); }}
        colors={colors}
      />
    </View>
    </WebScrollableContent>
  </Screen>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 16 },
  webNoShrink: { flexShrink: 0 },
  header: { height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  backButton: { width: 42, height: 42, alignItems: 'flex-start', justifyContent: 'center' },
  headerSpacer: { width: 42 },
  title: { fontFamily: 'Inter_700Bold', fontSize: 18, letterSpacing: 0.6 },
  metaRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 4 },
  stat: { minWidth: 48 },
  statLabel: { fontFamily: 'Inter_700Bold', fontSize: 9, letterSpacing: 0.9 },
  statValue: { fontFamily: 'Inter_700Bold', fontSize: 20, marginTop: 2 },
  latestStat: { flex: 1, minWidth: 90, borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  latestWord: { fontFamily: 'Inter_700Bold', fontSize: 15, marginTop: 2 },
  instruction: { fontFamily: 'Inter_500Medium', fontSize: 12, marginTop: 6, marginBottom: 4, textAlign: 'center' },
  gridActionRow: { height: 34, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  gridUtilityButton: { minWidth: 48, minHeight: 34, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  gridUtilityCount: { fontFamily: 'Inter_700Bold', fontSize: 12 },
  gridFrame: { aspectRatio: 1, alignSelf: 'center', borderWidth: 1, borderRadius: 16, overflow: 'hidden', padding: 3 },
  gridContent: { flex: 1 },
  webGridContent: { userSelect: 'none', touchAction: 'none' },
  gridRow: { flex: 1, flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center', justifyContent: 'center', borderWidth: 0.5 },
  letter: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  feedbackSlot: { minHeight: 26, alignItems: 'center', justifyContent: 'center' },
  feedbackText: { fontFamily: 'Inter_600SemiBold', fontSize: 12, textAlign: 'center' },
  bottomActions: { width: '100%', flexDirection: 'row', alignItems: 'stretch', gap: 5, marginTop: 'auto', marginBottom: 2 },
  creditAction: { flex: 1, minWidth: 0, minHeight: 44, paddingHorizontal: 2, borderWidth: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  creditActionTitle: { fontFamily: 'Inter_700Bold', fontSize: 11 },
  creditActionDetail: { fontFamily: 'Inter_500Medium', fontSize: 9, marginTop: 1 },
  endButton: { flex: 1.35, minWidth: 0, minHeight: 44, paddingHorizontal: 4, borderRadius: 12, marginBottom: 0 },
  loadingScreen: { alignItems: 'center', justifyContent: 'center', gap: 16 },
  loadingText: { fontFamily: 'Inter_600SemiBold', fontSize: 16 },
  errorText: { fontFamily: 'Inter_600SemiBold', fontSize: 16, textAlign: 'center', marginBottom: 10 },
});
