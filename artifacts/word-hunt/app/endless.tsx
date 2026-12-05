import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
} from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Screen, SoftButton } from '@/components/GameUI';
import { useColors } from '@/hooks/useColors';
import { ENDLESS_DICTIONARY } from '@/game/endlessDictionary';
import {
  createInitialEndlessSession,
  EMPTY_ENDLESS_STATS,
  type EndlessSession,
  type EndlessSessionResult,
  type EndlessSessionStats,
} from '@/game/endlessSession';
import { generateEndlessReplacement } from '@/game/endlessReplacementGenerator';
import type { EndlessCell } from '@/game/endlessWordFinder';
import { gridCellFromPoint, lineCells, type GridBounds } from '@/game/puzzle';
import { playSound } from '@/services/audio';

const BACKGROUND = require('../assets/images/backgrounds/mode-selection-background.png');
const BOARD_SIZE = 8;

function cellKey(cell: EndlessCell): string {
  return `${cell.row}-${cell.col}`;
}

function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}:${String(remainder).padStart(2, '0')}`;
}

const GridCell = memo(function GridCell({
  letter,
  selected,
  replacing,
  newlyAdded,
  backgroundColor,
  borderColor,
  letterColor,
  selectedLetterColor,
}: {
  letter: string;
  selected: boolean;
  replacing: boolean;
  newlyAdded: boolean;
  backgroundColor: string;
  borderColor: string;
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
    { opacity, backgroundColor: selected ? backgroundColor : undefined, borderColor },
  ]}>
    <Text style={[styles.letter, { color: selected ? selectedLetterColor : letterColor }]}>{letter}</Text>
  </Animated.View>;
});

const EndlessGrid = memo(function EndlessGrid({
  grid,
  selectedCells,
  replacing,
  newlyAdded,
  gridContentRef,
  onLayout,
  panHandlers,
}: {
  grid: string[][];
  selectedCells: EndlessCell[];
  replacing: boolean;
  newlyAdded: ReadonlySet<string>;
  gridContentRef: React.RefObject<View | null>;
  onLayout: () => void;
  panHandlers: ReturnType<typeof PanResponder.create>['panHandlers'];
}) {
  const colors = useColors();
  const selected = useMemo(() => new Set(selectedCells.map(cellKey)), [selectedCells]);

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
          replacing={replacing}
          newlyAdded={newlyAdded.has(key)}
          backgroundColor={colors.primary}
          borderColor={colors.border}
          letterColor={colors.foreground}
          selectedLetterColor={colors.primaryForeground}
        />;
      })}
    </View>)}
  </View>;
});

export default function EndlessScreen() {
  const router = useRouter();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const topInset = Platform.OS === 'web' ? Math.max(67, insets.top) : insets.top;
  const bottomInset = Platform.OS === 'web' ? Math.max(34, insets.bottom) : insets.bottom;
  const boardSize = Math.max(0, Math.min(
    width - 32,
    400,
    height - topInset - bottomInset - (width > height ? 190 : 224),
  ));

  const [ready, setReady] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [sessionStats, setSessionStats] = useState<EndlessSessionStats>(EMPTY_ENDLESS_STATS);
  const [grid, setGrid] = useState<string[][]>([]);
  const [selectedCells, setSelectedCells] = useState<EndlessCell[]>([]);
  const [replacing, setReplacing] = useState(false);
  const [newlyAdded, setNewlyAdded] = useState<Set<string>>(new Set());
  const [feedback, setFeedback] = useState<{ text: string; accepted: boolean } | null>(null);
  const [results, setResults] = useState<EndlessSessionResult | null>(null);

  const sessionRef = useRef<EndlessSession | null>(null);
  const selectedCellsRef = useRef<EndlessCell[]>([]);
  const replacingRef = useRef(false);
  const finishedRef = useRef(false);
  const mountedRef = useRef(true);
  const gridBoundsRef = useRef<GridBounds | null>(null);
  const gridContentRef = useRef<View>(null);
  const measurementVersion = useRef(0);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cellAnimationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    const timer = setTimeout(() => {
      try {
        const initial = createInitialEndlessSession(ENDLESS_DICTIONARY);
        sessionRef.current = initial.session;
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

  const cellFromEvent = useCallback((event: GestureResponderEvent): EndlessCell | null => {
    if (replacingRef.current || finishedRef.current) return null;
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
    if (!cell || replacingRef.current || finishedRef.current) return;
    selectedCellsRef.current = [cell];
    setSelectedCells([cell]);
    playSound('drag');
  }, []);

  const updateSelection = useCallback((cell: EndlessCell | null) => {
    const current = selectedCellsRef.current;
    const start = current[0];
    if (!cell || !start || replacingRef.current || finishedRef.current) return;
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

  const endSelection = useCallback(async (cancelled = false) => {
    const selection = selectedCellsRef.current;
    if (replacingRef.current || finishedRef.current) return;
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
    const session = sessionRef.current;
    if (!session || replacingRef.current || finishedRef.current) return;
    finishedRef.current = true;
    selectedCellsRef.current = [];
    setSelectedCells([]);
    setResults(session.end());
    playSound('tap');
  }, []);

  const returnToModes = useCallback(() => {
    playSound('tap');
    router.replace('/mode');
  }, [router]);

  if (results) {
    return <Screen style={{ ...styles.screen, paddingTop: topInset, paddingBottom: bottomInset + 12 }}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="endless-background">
        <Image source={BACKGROUND} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} accessible={false} />
      </View>
      <View style={styles.resultContent} testID="endless-results">
        <View style={[styles.resultIcon, { backgroundColor: colors.accent }]}><Feather name="award" size={34} color={colors.primary} /></View>
        <Text style={[styles.resultTitle, { color: colors.foreground }]}>HUNT COMPLETE</Text>
        <Text style={[styles.resultSubtitle, { color: colors.mutedForeground }]}>Your Endless Hunt session</Text>
        <View style={[styles.resultCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <ResultRow label="Final score" value={String(results.stats.score)} colors={colors} />
          <ResultRow label="Words discovered" value={String(results.stats.wordsDiscovered)} colors={colors} />
          <ResultRow label="Longest word" value={results.stats.longestWord || '—'} colors={colors} />
          <ResultRow label="Session duration" value={formatDuration(results.durationSeconds)} colors={colors} />
        </View>
        <SoftButton onPress={returnToModes} style={styles.returnButton} testID="endless-return-to-modes">
          BACK TO MODES
        </SoftButton>
      </View>
    </Screen>;
  }

  if (!ready) {
    return <Screen style={{ ...styles.screen, ...styles.loadingScreen, paddingTop: topInset, paddingBottom: bottomInset + 12 }}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Image source={BACKGROUND} style={StyleSheet.absoluteFill} contentFit="cover" transition={0} accessible={false} />
      </View>
      {setupError
        ? <>
          <Text style={[styles.errorText, { color: colors.foreground }]}>{setupError}</Text>
          <SoftButton onPress={() => router.replace('/mode')}>BACK TO MODES</SoftButton>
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
        accessibilityLabel="Back to modes"
        testID="endless-back-button"
        onPress={returnToModes}
        style={({ pressed }) => [styles.backButton, { opacity: pressed ? 0.65 : 1 }]}
      >
        <Feather name="arrow-left" size={22} color={colors.foreground} />
      </Pressable>
      <Text style={[styles.title, { color: colors.foreground }]}>ENDLESS HUNT</Text>
      <View style={styles.headerSpacer} />
    </View>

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

    <View style={[styles.gridFrame, {
      width: boardSize,
      borderColor: colors.border,
      backgroundColor: colors.card,
    }]} testID="endless-grid">
      <EndlessGrid
        grid={grid}
        selectedCells={selectedCells}
        replacing={replacing}
        newlyAdded={newlyAdded}
        gridContentRef={gridContentRef}
        onLayout={refreshGridBounds}
        panHandlers={panResponder.panHandlers}
      />
    </View>

    <View style={styles.feedbackSlot} accessibilityLiveRegion="polite" testID="endless-feedback">
      {replacing
        ? <Text style={[styles.feedbackText, { color: colors.mutedForeground }]}>Replacing letters…</Text>
        : feedback && <Text style={[
          styles.feedbackText,
          { color: feedback.accepted ? colors.success : colors.warning },
        ]}>{feedback.text}</Text>}
    </View>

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
  </Screen>;
}

function ResultRow({
  label,
  value,
  colors,
}: {
  label: string;
  value: string;
  colors: ReturnType<typeof useColors>;
}) {
  return <View style={styles.resultRow}>
    <Text style={[styles.resultLabel, { color: colors.mutedForeground }]}>{label}</Text>
    <Text style={[styles.resultValue, { color: colors.foreground }]}>{value}</Text>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 16 },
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
  gridFrame: { aspectRatio: 1, alignSelf: 'center', borderWidth: 1, borderRadius: 16, overflow: 'hidden', padding: 3 },
  gridContent: { flex: 1 },
  webGridContent: { userSelect: 'none', touchAction: 'none' },
  gridRow: { flex: 1, flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center', justifyContent: 'center', borderWidth: 0.5 },
  letter: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  feedbackSlot: { minHeight: 26, alignItems: 'center', justifyContent: 'center' },
  feedbackText: { fontFamily: 'Inter_600SemiBold', fontSize: 12, textAlign: 'center' },
  endButton: { width: '100%', minHeight: 44, marginTop: 'auto', marginBottom: 2 },
  loadingScreen: { alignItems: 'center', justifyContent: 'center', gap: 16 },
  loadingText: { fontFamily: 'Inter_600SemiBold', fontSize: 16 },
  errorText: { fontFamily: 'Inter_600SemiBold', fontSize: 16, textAlign: 'center', marginBottom: 10 },
  resultContent: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  resultIcon: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center' },
  resultTitle: { fontFamily: 'Inter_700Bold', fontSize: 24, letterSpacing: 1 },
  resultSubtitle: { fontFamily: 'Inter_500Medium', fontSize: 14, marginTop: -10 },
  resultCard: { width: '100%', maxWidth: 420, borderWidth: 1, borderRadius: 18, padding: 18, gap: 16, marginTop: 6 },
  resultRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  resultLabel: { fontFamily: 'Inter_500Medium', fontSize: 14 },
  resultValue: { fontFamily: 'Inter_700Bold', fontSize: 16, textAlign: 'right' },
  returnButton: { width: '100%', maxWidth: 420, marginTop: 8 },
});
