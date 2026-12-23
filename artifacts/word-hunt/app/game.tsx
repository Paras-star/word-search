import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, BackHandler, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type GestureResponderEvent } from 'react-native';
import { Image } from 'expo-image';
import { Redirect, useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { Header, Screen, CoinPill, SoftButton } from '@/components/GameUI';
import { CATEGORIES, getCategory, type Category } from '@/data/categories';
import { BONUS_WORDS } from '@/data/bonusWords';
import { generatePuzzle, gridCellFromPoint, lettersFor, lineCells, type GridBounds } from '@/game/puzzle';
import { getPuzzleCategory } from '@/game/puzzleConfig';
import { getOnboardingStep } from '@/game/onboarding';
import { dailyCategory, dailySeed, isDailyDatePlayable, parseLocalDateKey } from '@/game/daily';
import { getDailyPuzzle } from '@/game/dailyPuzzle';
import { isCategoryUnlocked } from '@/game/progression';
import { completionBonus, formatTime, scoreFoundWord } from '@/game/scoring';
import { homeColors } from '@/constants/homePalette';
import { buildFoundHighlights } from '@/game/foundHighlights';
import { responsiveGridSize } from '@/game/responsiveGridLayout';
import type { Cell, GameMode, Puzzle } from '@/game/types';
import { useGame } from '@/context/GameProvider';
import { rewardGateway } from '@/services/rewardGateway';
import { playSound } from '@/services/audio';
import { useColors } from '@/hooks/useColors';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import { RewardedAdButton } from '@/components/RewardedAdButton';
import { createHintReward, REWARDED_HINTS } from '@/services/rewardedBenefits';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ANIMALS_BACKGROUND_SOURCE, getPreparedAnimalBackground, prepareAnimalBackground } from '@/services/animalBackgroundPreparation';
import { NightPuzzleBackground } from '@/components/NightPuzzleBackground';
import { getNightHeaderTitleStyle, nightPuzzleColors, nightPuzzleTextStyle } from '@/constants/nightPuzzlePresentation';
import { trackAnalyticsEvent } from '@/services/analytics';
import { clearPuzzleSession, loadPuzzleSession, savePuzzleSession } from '@/services/puzzleSessionStorage';
import {
  advanceActiveElapsedSeconds,
  canStartNewPuzzle,
  createPuzzleSessionSnapshotController,
  getPuzzleCompletionTime,
  getPuzzleSessionKey,
  parseGameRoute,
  type PuzzleSession,
  type PuzzleSessionCompletion,
  type PuzzleSessionLoadResult,
  type PuzzleSessionRoute,
} from '@/game/puzzleSession';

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

function cellKey(cell: Cell) { return `${cell.row}-${cell.col}`; }
function sameCell(a: Cell, b: Cell) { return a.row === b.row && a.col === b.col; }
function nearCurrentLine(start: Cell, end: Cell, current: Cell[], size: number): Cell[] {
  if (current.length < 1) return [];
  let rowStep: number;
  let colStep: number;
  let steps: number;
  if (current.length === 1) {
    // Establish a diagonal on the first off-axis move when the endpoint is
    // only one neighboring cell away from its nearest diagonal cell.
    const rowDelta = end.row - start.row;
    const colDelta = end.col - start.col;
    const rowDistance = Math.abs(rowDelta);
    const colDistance = Math.abs(colDelta);
    if (rowDistance < 1 || colDistance < 1
      || Math.max(rowDistance, colDistance) > 2
      || Math.abs(rowDistance - colDistance) !== 1) return [];
    rowStep = Math.sign(rowDelta);
    colStep = Math.sign(colDelta);
    steps = Math.min(rowDistance, colDistance);
  } else {
    rowStep = current[1].row - start.row;
    colStep = current[1].col - start.col;
    const rowDistance = (end.row - start.row) * rowStep;
    const colDistance = (end.col - start.col) * colStep;
    if (rowStep === 0) {
      if (Math.abs(end.row - start.row) !== 1 || colDistance < 2) return [];
      steps = colDistance;
    } else if (colStep === 0) {
      if (Math.abs(end.col - start.col) !== 1 || rowDistance < 2) return [];
      steps = rowDistance;
    } else {
      if (rowDistance < 2 || colDistance < 2 || Math.abs(rowDistance - colDistance) !== 1) return [];
      steps = Math.min(rowDistance, colDistance);
    }
  }
  return lineCells(start, { row: start.row + rowStep * steps, col: start.col + colStep * steps }, size);
}
const GAME_PADDING = 16;
const BOARD_MAX_WIDTH = 380;
// Leave room for the header, status row, word list and hint button on short screens.
const NON_BOARD_HEIGHT = 350;
const GAME_HEADER_HEIGHT = 64;
const GAME_BOTTOM_PADDING = 14;

type GameParams = { categoryId?: string; mode?: GameMode; seed?: string; onboardingStep?: string; dailyDate?: string; resume?: string };

// Primitive visual props let unchanged cells skip work without comparing paths or
// changing the responder, explicit rows, or measured content view.
const GridCell = memo(function GridCell({ letter, backgroundColor, borderColor, borderRadius, color }: {
  letter: string; backgroundColor: string; borderColor: string; borderRadius?: number; color: string;
}) {
  return <View style={[styles.cell, { backgroundColor, borderColor, borderRadius }]}>
    <Text style={[styles.letter, { color }]}>{letter}</Text>
  </View>;
});

const PuzzleGrid = memo(function PuzzleGrid({ puzzle, selectedCells, hintCells, foundCellColors, gridContentRef, onLayout, panHandlers }: {
  puzzle: Puzzle;
  selectedCells: Cell[];
  hintCells: Cell[];
  foundCellColors: Map<string, string>;
  gridContentRef: React.RefObject<View | null>;
  onLayout: () => void;
  panHandlers: ReturnType<typeof PanResponder.create>['panHandlers'];
}) {
  const colors = useColors();
  const selectedKeys = useMemo(() => new Set(selectedCells.map(cellKey)), [selectedCells]);
  const hintKeys = useMemo(() => new Set(hintCells.map(cellKey)), [hintCells]);
  const getCellStyle = (cell: Cell) => {
    const key = cellKey(cell);
    const foundColor = foundCellColors.get(key);
    if (selectedKeys.has(key)) return { backgroundColor: colors.primary, borderColor: colors.primary, borderRadius: 4 };
    if (hintKeys.has(key)) return { backgroundColor: colors.accent };
    if (foundColor !== undefined) return { backgroundColor: foundColor, borderColor: foundColor };
    return { backgroundColor: colors.card };
  };

  return <View ref={gridContentRef} style={Platform.OS === 'web' ? [styles.gridContent, styles.webGridContent] : styles.gridContent} onLayout={onLayout} {...panHandlers}>
    {puzzle.grid.map((row, rowIndex) => <View key={rowIndex} style={styles.gridRow}>
      {row.map((letter, colIndex) => {
        const cellStyle = getCellStyle({ row: rowIndex, col: colIndex });
        return <GridCell key={colIndex} letter={letter}
          backgroundColor={cellStyle.backgroundColor}
          borderColor={cellStyle.borderColor ?? colors.border}
          borderRadius={cellStyle.borderRadius}
          color={selectedKeys.has(`${rowIndex}-${colIndex}`) ? '#FFFFFF' : colors.foreground} />;
      })}
    </View>)}
  </View>;
});

const WordTargets = memo(function WordTargets({ words, foundWords, wordLabels, expandedWordCount }: {
  words: string[]; foundWords: string[]; wordLabels?: Record<string, string>; expandedWordCount: number;
}) {
  const colors = useColors();
  return <>
    <View style={styles.listHeader}><Text style={[styles.listTitle, { color: colors.foreground }]}>Find these words</Text><Text style={[styles.progress, { color: colors.mutedForeground }]}>{foundWords.length}/{words.length}</Text></View>
    <View style={[styles.words, expandedWordCount > 0 && { maxHeight: Math.ceil(expandedWordCount / 3) * 29, overflow: 'visible' }]}>{words.map((word) => <View key={word} style={styles.wordItem}><Feather name={foundWords.includes(word) ? 'check' : 'circle'} size={14} color={foundWords.includes(word) ? colors.success : colors.border} /><Text style={[styles.word, { color: foundWords.includes(word) ? colors.foundWord : colors.foreground, textDecorationLine: foundWords.includes(word) ? 'line-through' : 'none' }]}>{wordLabels?.[word] ?? word}</Text></View>)}</View>
  </>;
});

export default function GameScreen() {
  const params = useLocalSearchParams<GameParams>();
  const router = useRouter();
  const routeResolution = parseGameRoute(params);
  const routeIdentityKeys = ['categoryId', 'mode', 'seed', 'onboardingStep', 'dailyDate'] as const;
  const resumeOnly = params.resume === '1' && routeIdentityKeys.every(key => params[key] === undefined);
  const routeIsLoadable = routeResolution.status === 'valid' || resumeOnly;
  const requestedKey = routeResolution.status === 'valid'
    ? routeResolution.route.key
    : resumeOnly ? 'resume:latest' : 'invalid:route';
  const resumeRequested = params.resume === '1';
  const [loaded, setLoaded] = useState<{ key: string; result: PuzzleSessionLoadResult } | null>(null);
  const [retryVersion, setRetryVersion] = useState(0);
  const [resumeSavedSession, setResumeSavedSession] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoaded(null);
    setGateError(null);
    setResumeSavedSession(false);
    if (!routeIsLoadable) return () => { active = false; };
    void loadPuzzleSession().then(result => {
      if (active) setLoaded({ key: requestedKey, result });
    });
    return () => { active = false; };
  }, [requestedKey, retryVersion, routeIsLoadable]);

  if (routeResolution.status === 'invalid' && !resumeOnly) {
    return <Redirect href={routeResolution.redirectTo} />;
  }
  if (!loaded || loaded.key !== requestedKey) {
    return <Screen style={styles.gateScreen}><Text style={styles.gateCopy}>Loading saved puzzle…</Text></Screen>;
  }
  if (loaded.result.status === 'error') {
    return <Screen style={styles.gateScreen}>
      <Text style={styles.gateTitle}>Saved puzzle unavailable</Text>
      <Text style={styles.gateCopy}>Your saved puzzle could not be read. It has not been overwritten.</Text>
      <SoftButton onPress={() => setRetryVersion(value => value + 1)}>RETRY</SoftButton>
      <SoftButton onPress={() => router.back()}>GO BACK</SoftButton>
    </Screen>;
  }

  const savedSession = loaded.result.status === 'available' ? loaded.result.session : null;
  const savedMatchesRoute = savedSession?.route.key === requestedKey;
  if (savedSession && (resumeRequested || savedMatchesRoute || resumeSavedSession)) {
    const restoredParams = paramsForSession(savedSession);
    return <GameSession key={`saved:${savedSession.route.key}`} params={restoredParams} initialSession={savedSession} />;
  }

  const clearAndContinue = async () => {
    setGateError(null);
    try {
      await clearPuzzleSession();
      setLoaded({ key: requestedKey, result: { status: 'none' } });
    } catch {
      setGateError('The saved puzzle could not be removed. Your current puzzle has not started.');
    }
  };
  const confirmClearAndContinue = (invalid: boolean) => {
    const title = invalid ? 'Remove damaged puzzle data?' : 'Abandon the saved puzzle?';
    const message = invalid
      ? 'This saved puzzle cannot be restored. Remove it and continue with a new puzzle?'
      : 'Your saved progress will be deleted. Start this new puzzle instead?';
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}`)) void clearAndContinue();
      return;
    }
    Alert.alert(title, message, [
      { text: 'Keep Saved Puzzle', style: 'cancel' },
      { text: invalid ? 'Remove and Continue' : 'Abandon and Start', style: 'destructive', onPress: () => { void clearAndContinue(); } },
    ]);
  };

  if (resumeRequested) {
    const invalid = loaded.result.status === 'invalid';
    const resumeMessage = loaded.result.status === 'invalid'
      ? loaded.result.reason
      : 'There is no unfinished puzzle to resume.';
    return <Screen style={styles.gateScreen}>
      <Text style={styles.gateTitle}>{invalid ? 'Saved puzzle needs attention' : 'No saved puzzle found'}</Text>
      <Text style={styles.gateCopy}>{resumeMessage}</Text>
      {invalid && <SoftButton onPress={() => confirmClearAndContinue(true)}>REMOVE SAVED PUZZLE</SoftButton>}
      <SoftButton onPress={() => router.replace('/')}>GO HOME</SoftButton>
      <SoftButton onPress={() => setRetryVersion(value => value + 1)}>RETRY</SoftButton>
      {gateError && <Text style={styles.gateError}>{gateError}</Text>}
    </Screen>;
  }

  if (savedSession) {
    return <Screen style={styles.gateScreen}>
      <Text style={styles.gateTitle}>Unfinished puzzle saved</Text>
      <Text style={styles.gateCopy}>
        {savedSession.route.dailyDate
          ? `Daily puzzle · ${savedSession.route.dailyDate}`
          : savedSession.route.onboardingStep !== undefined
            ? `Tutorial · step ${savedSession.route.onboardingStep + 1}`
            : `${savedSession.route.categoryId} · ${savedSession.route.mode === 'time' ? 'Time Mode' : 'Classic'}`}
        {'\n'}{savedSession.foundWords.length} of {savedSession.puzzle.words.length} words found
      </Text>
      <SoftButton onPress={() => setResumeSavedSession(true)}>RESUME SAVED PUZZLE</SoftButton>
      <SoftButton onPress={() => confirmClearAndContinue(false)}>ABANDON AND START THIS PUZZLE</SoftButton>
      <SoftButton onPress={() => router.back()}>KEEP SAVED PUZZLE</SoftButton>
      {gateError && <Text style={styles.gateError}>{gateError}</Text>}
    </Screen>;
  }
  if (loaded.result.status === 'invalid') {
    return <Screen style={styles.gateScreen}>
      <Text style={styles.gateTitle}>Saved puzzle needs attention</Text>
      <Text style={styles.gateCopy}>{loaded.result.reason} Remove it before starting another puzzle.</Text>
      <SoftButton onPress={() => confirmClearAndContinue(true)}>REMOVE SAVED PUZZLE</SoftButton>
      <SoftButton onPress={() => router.back()}>GO BACK</SoftButton>
      {gateError && <Text style={styles.gateError}>{gateError}</Text>}
    </Screen>;
  }
  if (routeResolution.status === 'valid'
    && canStartNewPuzzle(true, loaded.key, requestedKey, loaded.result.status)) {
    return <GameSession key={requestedKey} params={paramsForRoute(routeResolution.route)} initialSession={null} />;
  }
  return <Screen style={styles.gateScreen}><Text style={styles.gateCopy}>Checking saved puzzle…</Text></Screen>;
}

function paramsForRoute(route: PuzzleSessionRoute): GameParams {
  return {
    categoryId: route.categoryId,
    mode: route.mode,
    seed: route.seed,
    ...(route.onboardingStep === undefined ? {} : { onboardingStep: String(route.onboardingStep) }),
    ...(route.dailyDate === undefined ? {} : { dailyDate: route.dailyDate }),
  };
}

function paramsForSession(session: PuzzleSession): GameParams {
  return {
    categoryId: session.route.categoryId,
    mode: session.route.mode,
    seed: session.route.seed,
    ...(session.route.onboardingStep === undefined ? {} : { onboardingStep: String(session.route.onboardingStep) }),
    ...(session.route.dailyDate === undefined ? {} : { dailyDate: session.route.dailyDate }),
  };
}

function GameSession({ params, initialSession }: { params: GameParams; initialSession: PuzzleSession | null }) {
  const router = useRouter();
  const navigation = useNavigation();
  const colors = useColors();
  const { width, height } = useWindowDimensions();
  const { top, bottom } = useSafeAreaInsets();
  const { categoryId, mode: rawMode, seed, onboardingStep: rawOnboardingStep, dailyDate: rawDailyDate } = params;
  const requestedStep = rawOnboardingStep === undefined ? null : Number(rawOnboardingStep);
  const onboarding = requestedStep !== null && Number.isInteger(requestedStep) ? getOnboardingStep(requestedStep) : undefined;
  const daily = !onboarding && rawDailyDate !== undefined && parseLocalDateKey(rawDailyDate)
    ? { category: dailyCategory(rawDailyDate), seed: dailySeed(rawDailyDate) } : null;
  const expandedWordCount = onboarding?.words.length
    ?? (!daily && ['human-anatomy', 'emotions', 'workshop', 'mythology', 'kitchen', 'transport', 'buildings', 'furniture', 'travel', 'agriculture'].includes(categoryId ?? '') ? getCategory(categoryId).words.length : 0);
  const extraWordHeight = Math.max(0, Math.ceil(expandedWordCount / 3) - 3) * 29;
  const mode: GameMode = onboarding || daily ? 'classic' : rawMode === 'time' ? 'time' : 'classic';
  const category: Category = onboarding
    ? { id: `onboarding-${requestedStep}`, name: onboarding.label, emoji: '✨', words: onboarding.words }
    : daily?.category ?? getCategory(categoryId);
  const puzzleSeed = initialSession?.route.seed ?? (onboarding ? onboarding.seed : daily?.seed ?? seed ?? `${category.id}:default`);
  const puzzleRoute = useRef<PuzzleSessionRoute>(initialSession?.route ?? {
    key: getPuzzleSessionKey({
      categoryId: category.id,
      mode,
      seed: puzzleSeed,
      ...(onboarding && requestedStep !== null ? { onboardingStep: requestedStep } : {}),
      ...(daily && rawDailyDate ? { dailyDate: rawDailyDate } : {}),
    }),
    categoryId: category.id,
    mode,
    seed: puzzleSeed,
    ...(onboarding && requestedStep !== null ? { onboardingStep: requestedStep } : {}),
    ...(daily && rawDailyDate ? { dailyDate: rawDailyDate } : {}),
  }).current;
  const usesCategoryBackground = rawOnboardingStep === undefined && rawDailyDate === undefined;
  const nightTextStyle = usesCategoryBackground ? undefined : nightPuzzleTextStyle;
  const [animalBackground, setAnimalBackground] = useState(getPreparedAnimalBackground);
  useEffect(() => {
    if (!usesCategoryBackground) return;
    let active = true;
    // Handles direct/fast entry too; ordinary entry reuses the mode-screen work.
    void prepareAnimalBackground().then(image => {
      if (active) setAnimalBackground(image);
    }).catch(error => {
      console.warn('[Word Hunt background] Animals preparation failed; using the source image.', error);
    });
    return () => { active = false; };
  }, [usesCategoryBackground]);
  const { coins, awardPuzzleCompletion, completeLevel, completeOnboardingStep, completeDailyPuzzle, completedDailyPuzzles, completedLevels, onboardingStep } = useGame();
  // Saving the first completion updates progress before navigation; keep this puzzle unchanged.
  const activePuzzle = useRef<{ categoryId: string; seed: string; puzzle: Puzzle } | null>(null);
  if (activePuzzle.current?.categoryId !== category.id || activePuzzle.current.seed !== puzzleSeed) {
    activePuzzle.current = {
      categoryId: category.id,
      seed: puzzleSeed,
      puzzle: initialSession?.puzzle
        ?? (daily ? getDailyPuzzle(rawDailyDate!) : generatePuzzle(onboarding ? category : getPuzzleCategory(category, completedLevels), puzzleSeed, onboarding?.options)),
    };
  }
  const puzzle = activePuzzle.current.puzzle;
  const boardSize = responsiveGridSize({
    width,
    height,
    top,
    bottom,
    horizontalPadding: GAME_PADDING * 2,
    maxWidth: BOARD_MAX_WIDTH,
    heightReserve: NON_BOARD_HEIGHT + (onboarding ? 48 + extraWordHeight : daily ? 28 : extraWordHeight),
    webMaxHeight: height - top - bottom - GAME_HEADER_HEIGHT - GAME_BOTTOM_PADDING,
    gridSize: puzzle.size,
    isWeb: Platform.OS === 'web',
  });
  const [score, setScore] = useState(initialSession?.score ?? 0);
  const [elapsed, setElapsed] = useState(initialSession?.elapsedSeconds ?? 0);
  const [timeLeft, setTimeLeft] = useState(initialSession?.timeLeftSeconds ?? 120);
  const [hints, setHints] = useState(initialSession?.hints ?? 3);
  const [hintCells, setHintCells] = useState<Cell[]>([]);
  const hintTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [foundWords, setFoundWords] = useState<string[]>(initialSession?.foundWords ?? []);
  const [bonusWords, setBonusWords] = useState<string[]>(initialSession?.bonusWords ?? []);
  const [foundPaths, setFoundPaths] = useState<Record<string, Cell[]>>(initialSession?.foundPaths ?? {});
  const [selectedCells, setSelectedCells] = useState<Cell[]>([]);
  const [feedback, setFeedback] = useState<'idle' | 'wrong' | 'bonus'>('idle');
  const [finishError, setFinishError] = useState(false);
  const [sessionSaveError, setSessionSaveError] = useState(false);
  const [exitPromptVisible, setExitPromptVisible] = useState(false);
  const [exitPromptError, setExitPromptError] = useState(false);
  const gridBoundsRef = useRef<GridBounds | null>(null);
  const measurementVersion = useRef(0);
  const gridContentRef = useRef<View>(null);
  const selectedCellsRef = useRef<Cell[]>([]);
  const completionStarted = useRef(initialSession?.status === 'completing');
  const completionWorkStarted = useRef(false);
  const restoredCompletionStarted = useRef(false);
  const completionState = useRef<PuzzleSessionCompletion | null>(initialSession?.completion ?? null);
  const completionStage = useRef(initialSession?.completion?.stage ?? 0);
  const analyticsCompletionCaptured = useRef((initialSession?.completion?.stage ?? 0) >= 2);
  const analyticsStarted = useRef(Boolean(initialSession));
  const analyticsLifecycleEnded = useRef(initialSession?.status === 'completing');
  const analyticsStartedAt = useRef(initialSession?.analyticsStartedAtMs ?? Date.now());
  const completionSoundPlayed = useRef(false);
  const startTime = useRef(initialSession?.startedAtMs ?? Date.now());
  const foundRef = useRef(initialSession?.foundWords ?? []);
  const routeIsPlayableRef = useRef(false);
  const allowNavigationRef = useRef(false);
  const pendingExitAction = useRef<(() => void) | null>(null);
  const exitPromptOpen = useRef(false);
  const sessionWritesEnabled = useRef(true);
  const appIsActiveRef = useRef(AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
  const derivedCompletion = completionState.current ?? (foundWords.length === puzzle.words.length
    ? {
      stage: 0,
      finalScore: score + completionBonus(mode, timeLeft),
      finalTime: getPuzzleCompletionTime(mode, elapsed, timeLeft),
    }
    : null);
  const sessionSnapshot = useMemo<PuzzleSession>(() => ({
    version: 1,
    status: derivedCompletion ? 'completing' : 'active',
    route: puzzleRoute,
    puzzle,
    difficulty: puzzle.size,
    score,
    elapsedSeconds: elapsed,
    timeLeftSeconds: timeLeft,
    hints,
    foundWords,
    bonusWords,
    foundPaths,
    startedAtMs: startTime.current,
    analyticsStartedAtMs: analyticsStartedAt.current,
    updatedAtMs: Date.now(),
    ...(derivedCompletion ? { completion: derivedCompletion } : {}),
  }), [puzzleRoute, puzzle, score, elapsed, timeLeft, hints, foundWords, bonusWords, foundPaths, derivedCompletion]);
  const sessionSnapshotController = useRef<ReturnType<typeof createPuzzleSessionSnapshotController> | null>(null);
  if (!sessionSnapshotController.current) {
    sessionSnapshotController.current = createPuzzleSessionSnapshotController(sessionSnapshot);
  }
  const updateSessionSnapshot = useCallback((patch: Partial<PuzzleSession>) => {
    return sessionSnapshotController.current!.update(patch);
  }, []);
  const analyticsPuzzleType = onboarding ? 'onboarding' : daily ? 'daily' : 'standard';
  const recordAbandonment = useCallback(() => {
    if (!analyticsStarted.current || analyticsLifecycleEnded.current) return;
    analyticsLifecycleEnded.current = true;
    trackAnalyticsEvent('puzzle_abandoned', {
      mode,
      puzzle_type: analyticsPuzzleType,
      elapsed_seconds: Math.max(0, Math.floor((Date.now() - analyticsStartedAt.current) / 1000)),
    });
  }, [analyticsPuzzleType, mode]);
  const persistCurrentSession = useCallback(async () => {
    if (!sessionWritesEnabled.current || !routeIsPlayableRef.current) return;
    await sessionSnapshotController.current!.persist(savePuzzleSession);
    setSessionSaveError(false);
  }, []);
  const requestExitPrompt = useCallback((action: () => void) => {
    if (completionStarted.current || exitPromptOpen.current) return;
    exitPromptOpen.current = true;
    pendingExitAction.current = action;
    setExitPromptError(false);
    setExitPromptVisible(true);
  }, []);
  const confirmExitPuzzle = useCallback(async () => {
    try {
      await sessionSnapshotController.current!.persist(savePuzzleSession);
      setSessionSaveError(false);
      const action = pendingExitAction.current;
      pendingExitAction.current = null;
      exitPromptOpen.current = false;
      setExitPromptVisible(false);
      allowNavigationRef.current = true;
      recordAbandonment();
      action?.();
      allowNavigationRef.current = false;
    } catch {
      setExitPromptError(true);
    }
  }, [recordAbandonment]);
  const stayInPuzzle = useCallback(() => {
    pendingExitAction.current = null;
    exitPromptOpen.current = false;
    setExitPromptError(false);
    setExitPromptVisible(false);
  }, []);
  useEffect(() => {
    if (analyticsStarted.current) return;
    analyticsStarted.current = true;
    analyticsStartedAt.current = Date.now();
    updateSessionSnapshot({ analyticsStartedAtMs: analyticsStartedAt.current });
    trackAnalyticsEvent('puzzle_started', { mode, puzzle_type: analyticsPuzzleType });
    if (analyticsPuzzleType === 'daily') trackAnalyticsEvent('daily_puzzle_started', {});
  }, [analyticsPuzzleType, mode, updateSessionSnapshot]);
  useEffect(() => {
    if (!sessionWritesEnabled.current || !routeIsPlayableRef.current) return;
    void sessionSnapshotController.current!.persist(savePuzzleSession).then(() => {
      setSessionSaveError(false);
    }).catch(() => {
      setSessionSaveError(true);
    });
  }, [sessionSnapshot]);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      appIsActiveRef.current = state === 'active';
      if (state !== 'active') void persistCurrentSession().catch(() => setSessionSaveError(true));
    });
    return () => subscription.remove();
  }, [persistCurrentSession]);
  useEffect(() => navigation.addListener('beforeRemove', event => {
    if (!routeIsPlayableRef.current) return;
    if (allowNavigationRef.current) {
      recordAbandonment();
      return;
    }
    event.preventDefault();
    if (completionStarted.current) return;
    requestExitPrompt(() => navigation.dispatch(event.data.action));
  }), [navigation, recordAbandonment, requestExitPrompt]);
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!routeIsPlayableRef.current) return false;
      if (completionStarted.current) return true;
      requestExitPrompt(() => {
        if (router.canGoBack()) router.back();
        else router.replace(onboarding ? '/' : daily ? '/daily' : '/categories');
      });
      return true;
    });
    return () => subscription.remove();
  }, [daily, onboarding, requestExitPrompt, router]));
  const hintAd = useRewardedAd('puzzle-hints');
  // Only the focused, mounted, unfinished puzzle may receive a rewarded-hint grant.
  const activePuzzleKey = useRef<string | null>(null);
  const adPaused = useRef(false);
  useFocusEffect(useCallback(() => {
    activePuzzleKey.current = puzzle.id;
    setHintCells([]);
    return () => {
      activePuzzleKey.current = null;
      if (hintTimeout.current) clearTimeout(hintTimeout.current);
      hintTimeout.current = null;
    };
  }, [puzzle.id]));
  const watchHintAd = useCallback(() => {
    if (adPaused.current || hintAd.loading || completionStarted.current || foundWords.length === puzzle.words.length) return;
    const onEarned = createHintReward(
      puzzle.id,
      () => completionStarted.current ? null : activePuzzleKey.current,
      (amount) => {
        const nextHints = sessionSnapshotController.current!.snapshot().hints + amount;
        updateSessionSnapshot({ hints: nextHints });
        setHints(nextHints);
      },
    );
    adPaused.current = true;
    const pausedAt = Date.now();
    playSound('tap');
    void hintAd.watch(onEarned).finally(() => {
      adPaused.current = false;
      // Keep the ad presentation out of classic-mode final-time bookkeeping.
      startTime.current += Date.now() - pausedAt;
      updateSessionSnapshot({ startedAtMs: startTime.current });
    });
  }, [hintAd.loading, hintAd.watch, foundWords.length, puzzle.id, puzzle.words.length, updateSessionSnapshot]);

  const persistCompletionStage = useCallback(async (completion: PuzzleSessionCompletion, stage: number) => {
    const updated = { ...completion, stage };
    completionState.current = updated;
    completionStage.current = stage;
    const snapshot = updateSessionSnapshot({
      status: 'completing',
      completion: updated,
    });
    await savePuzzleSession(snapshot);
  }, [updateSessionSnapshot]);
  const clearSessionAndNavigate = useCallback(async (destination: () => void) => {
    sessionWritesEnabled.current = false;
    try {
      await clearPuzzleSession();
    } catch (error) {
      sessionWritesEnabled.current = true;
      throw error;
    }
    setSessionSaveError(false);
    allowNavigationRef.current = true;
    destination();
    allowNavigationRef.current = false;
  }, []);
  const finish = useCallback(async (restoredCompletion?: PuzzleSessionCompletion) => {
    if (completionWorkStarted.current) return;
    if (completionStarted.current && !restoredCompletion) return;
    completionStarted.current = true;
    completionWorkStarted.current = true;
    const initialCompletion = restoredCompletion ?? completionState.current ?? {
      stage: 0,
      finalScore: score + completionBonus(mode, timeLeft),
      finalTime: getPuzzleCompletionTime(mode, elapsed, timeLeft),
    };
    completionState.current = initialCompletion;
    const finalScore = initialCompletion.finalScore;
    const finalTime = initialCompletion.finalTime;
    try {
      const startSnapshot = updateSessionSnapshot({
        status: 'completing',
        completion: initialCompletion,
      });
      await savePuzzleSession(startSnapshot);
      if (onboarding && requestedStep !== null) {
        if (completionStage.current < 1) {
          const awarded = await completeOnboardingStep(requestedStep);
          await persistCompletionStage(initialCompletion, 1);
          if (awarded) {
            trackAnalyticsEvent('coins_earned', { amount: 10, source: 'onboarding' });
            trackAnalyticsEvent('puzzle_completed', {
              mode,
              puzzle_type: 'onboarding',
              duration_seconds: finalTime,
            });
            if (requestedStep === 5) trackAnalyticsEvent('onboarding_completed', {});
          }
          analyticsLifecycleEnded.current = true;
        }
        await clearSessionAndNavigate(() => router.replace({
          pathname: '/results',
          params: { onboardingStep: String(requestedStep), score: String(finalScore), time: String(finalTime) },
        }));
        return;
      }
      if (rawDailyDate !== undefined) {
        if (!daily) throw new Error('Daily puzzle identity is invalid.');
        if (completionStage.current < 1) {
          const awarded = await completeDailyPuzzle(rawDailyDate, true);
          await persistCompletionStage(initialCompletion, 1);
          if (awarded) {
            trackAnalyticsEvent('coins_earned', { amount: 20, source: 'daily_puzzle' });
            trackAnalyticsEvent('puzzle_completed', {
              mode: 'classic',
              puzzle_type: 'daily',
              duration_seconds: finalTime,
            });
            trackAnalyticsEvent('daily_puzzle_completed', {
              duration_seconds: finalTime,
            });
          }
          analyticsLifecycleEnded.current = true;
        }
        await clearSessionAndNavigate(() => router.replace({
          pathname: '/results',
          params: { dailyDate: rawDailyDate, score: String(finalScore), time: String(finalTime) },
        }));
        return;
      }
      if (completionStage.current < 1) {
        const awarded = await awardPuzzleCompletion(puzzle.id, 50);
        await persistCompletionStage(initialCompletion, 1);
        if (awarded) trackAnalyticsEvent('coins_earned', { amount: 50, source: 'puzzle_completion' });
      }
      if (completionStage.current < 2) {
        await completeLevel(category.id);
        await persistCompletionStage(initialCompletion, 2);
        if (!completionSoundPlayed.current) {
          completionSoundPlayed.current = true;
          playSound('complete');
        }
      }
      if (!analyticsCompletionCaptured.current) {
        analyticsCompletionCaptured.current = true;
        analyticsLifecycleEnded.current = true;
        trackAnalyticsEvent('puzzle_completed', {
          mode,
          puzzle_type: 'standard',
          duration_seconds: finalTime,
        });
      }
      if (completionStage.current < 3) {
        await rewardGateway.onPuzzleCompleted({ puzzleId: puzzle.id, categoryId: category.id, mode, score: finalScore });
        await persistCompletionStage(initialCompletion, 3);
        trackAnalyticsEvent('dumpling_awarded', { source: 'puzzle_completion' });
      }
      await clearSessionAndNavigate(() => router.replace({
        pathname: '/reward',
        params: { categoryId: category.id, mode, score: String(finalScore), time: String(finalTime), puzzleId: puzzle.id },
      }));
    } catch {
      completionWorkStarted.current = false;
      setFinishError(true);
    }
  }, [awardPuzzleCompletion, category.id, clearSessionAndNavigate, completeLevel, completeOnboardingStep, completeDailyPuzzle, daily, elapsed, mode, onboarding, persistCompletionStage, puzzle.id, rawDailyDate, requestedStep, router, score, timeLeft, updateSessionSnapshot]);

  const endTimeMode = useCallback(async () => {
    sessionWritesEnabled.current = false;
    try {
      await clearPuzzleSession();
      setSessionSaveError(false);
    } catch {
      sessionWritesEnabled.current = true;
      setSessionSaveError(true);
      return;
    }
    allowNavigationRef.current = true;
    router.replace({ pathname: '/results', params: { categoryId: category.id, mode, score: String(score), time: '120', gameOver: '1' } });
    allowNavigationRef.current = false;
  }, [category.id, mode, router, score]);

  useEffect(() => {
    const timer = setInterval(() => {
      if (!routeIsPlayableRef.current || !appIsActiveRef.current
        || completionStarted.current || adPaused.current) return;
      if (mode === 'classic') {
        const nextElapsed = advanceActiveElapsedSeconds(
          sessionSnapshotController.current!.snapshot().elapsedSeconds,
          appIsActiveRef.current,
        );
        updateSessionSnapshot({ elapsedSeconds: nextElapsed });
        setElapsed(nextElapsed);
        return;
      }
      const currentTimeLeft = sessionSnapshotController.current!.snapshot().timeLeftSeconds;
      if (currentTimeLeft <= 1) {
        clearInterval(timer);
        updateSessionSnapshot({ timeLeftSeconds: 0 });
        setTimeLeft(0);
        playSound('gameOver');
        recordAbandonment();
        void endTimeMode();
        return;
      }
      if (currentTimeLeft <= 30) playSound('countdown');
      const nextTimeLeft = currentTimeLeft - 1;
      updateSessionSnapshot({ timeLeftSeconds: nextTimeLeft });
      setTimeLeft(nextTimeLeft);
    }, 1000);
    return () => clearInterval(timer);
  }, [category.id, endTimeMode, mode, recordAbandonment, score, updateSessionSnapshot]);

  useEffect(() => {
    if (initialSession?.status === 'completing' && !restoredCompletionStarted.current) {
      restoredCompletionStarted.current = true;
      void finish(initialSession.completion);
    } else if (foundWords.length === puzzle.words.length) {
      void finish();
    }
  }, [finish, foundWords.length, initialSession, puzzle.words.length]);

  const refreshGridBounds = useCallback(() => {
    const version = ++measurementVersion.current;
    gridBoundsRef.current = null;
    gridContentRef.current?.measureInWindow((x, y, width, height) => {
      if (version === measurementVersion.current && width > 0 && height > 0) {
        gridBoundsRef.current = { x, y, width, height };
      }
    });
  }, []);

  const cellFromEvent = (event: GestureResponderEvent): Cell | null => {
    const bounds = gridBoundsRef.current;
    if (!bounds) return null;
    const { pageX, pageY } = event.nativeEvent;
    // RN Web measures in viewport coordinates; DOM page coordinates include scroll.
    return gridCellFromPoint(
      Platform.OS === 'web' ? pageX - window.scrollX : pageX,
      Platform.OS === 'web' ? pageY - window.scrollY : pageY,
      bounds,
      puzzle.size,
    );
  };

  const grantSelection = (cell: Cell | null) => {
    if (!cell) return;
    const previous = selectedCellsRef.current;
    const selection = [cell];
    selectedCellsRef.current = selection;
    setSelectedCells(selection);
    if (!previous.some((item) => sameCell(item, cell))) playSound('drag');
  };

  const updateSelection = (cell: Cell | null) => {
    const current = selectedCellsRef.current;
    const start = current[0];
    if (!cell || !start) return;
    if (sameCell(current[current.length - 1], cell)) return;
    const exact = lineCells(start, cell, puzzle.size);
    // Only tolerate a one-cell drift after the gesture has established a straight direction.
    const next = exact.length ? exact : nearCurrentLine(start, cell, current, puzzle.size);
    if (next.length && (next.length !== current.length || next.some((item, index) => !sameCell(item, current[index])))) {
      const addedCells = next.filter((item) => !current.some((selected) => sameCell(selected, item)));
      selectedCellsRef.current = next;
      setSelectedCells(next);
      addedCells.forEach(() => playSound('drag'));
    }
  };

  const endSelection = (suppressInvalidSound = false) => {
    const selection = selectedCellsRef.current;
    selectedCellsRef.current = [];
    setSelectedCells([]);
    if (!selection.length || completionStarted.current) return;
    const selectedWord = lettersFor(puzzle.grid, selection);
    const reversed = selectedWord.split('').reverse().join('');
    const target = puzzle.words.find((word) => !foundRef.current.includes(word) && (word === selectedWord || word === reversed));
    if (target) {
      const current = sessionSnapshotController.current!.snapshot();
      if (current.foundWords.includes(target)) return;
      const nextFoundWords = [...current.foundWords, target];
      const nextFoundPaths = {
        ...current.foundPaths,
        [target]: selectedWord === target ? selection : [...selection].reverse(),
      };
      const nextScore = scoreFoundWord(current.score, true);
      const completed = nextFoundWords.length === puzzle.words.length;
      const completion = completed ? {
        stage: 0,
        finalScore: nextScore + completionBonus(mode, current.timeLeftSeconds),
        finalTime: getPuzzleCompletionTime(mode, current.elapsedSeconds, current.timeLeftSeconds),
      } : null;
      foundRef.current = nextFoundWords;
      completionState.current = completion;
      updateSessionSnapshot({
        status: completed ? 'completing' : 'active',
        foundWords: nextFoundWords,
        foundPaths: nextFoundPaths,
        score: nextScore,
        ...(completion ? { completion } : {}),
      });
      setFoundWords(nextFoundWords);
      setFoundPaths(nextFoundPaths);
      setScore(nextScore);
      playSound('correct');
      setFeedback('idle');
    } else if (selectedWord.length >= 3 && BONUS_WORDS.has(selectedWord)
      && !sessionSnapshotController.current!.snapshot().bonusWords.includes(selectedWord)
      && !puzzle.words.includes(selectedWord)) {
      const current = sessionSnapshotController.current!.snapshot();
      const nextBonusWords = [...current.bonusWords, selectedWord];
      const nextScore = scoreFoundWord(current.score, false);
      updateSessionSnapshot({ bonusWords: nextBonusWords, score: nextScore });
      setBonusWords(nextBonusWords);
      setScore(nextScore);
      playSound('bonus');
      setFeedback('bonus');
    } else {
      if (!suppressInvalidSound && selectedWord.length >= 2) playSound('wrong');
      setFeedback('wrong');
    }
  };

  const panResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (event) => {
      grantSelection(cellFromEvent(event));
    },
    onPanResponderMove: (event) => updateSelection(cellFromEvent(event)),
    onPanResponderRelease: () => endSelection(false),
    onPanResponderTerminate: () => endSelection(true),
  }), [puzzle]);

  const useHint = () => {
    if (hints <= 0 || hintTimeout.current || adPaused.current || completionStarted.current
      || activePuzzleKey.current !== puzzle.id) return;
    const remaining = puzzle.words.filter(word => {
      if (foundRef.current.includes(word)) return false;
      const cells = puzzle.placements[word]?.cells;
      return cells?.length === word.length && cells.length > 0 && cells.every((cell, index) =>
        Number.isInteger(cell.row) && Number.isInteger(cell.col)
        && cell.row >= 0 && cell.col >= 0 && puzzle.grid[cell.row]?.[cell.col] === word[index]);
    });
    if (!remaining.length) return;
    const word = remaining[Math.floor(Math.random() * remaining.length)];
    const cells = puzzle.placements[word].cells;
    // Lock before any state updates; rapid duplicate taps cannot spend another hint.
    const timer = setTimeout(() => {
      if (hintTimeout.current !== timer) return;
      hintTimeout.current = null;
      if (activePuzzleKey.current === puzzle.id) setHintCells([]);
    }, 1500);
    hintTimeout.current = timer;
    const nextHints = Math.max(0, sessionSnapshotController.current!.snapshot().hints - 1);
    updateSessionSnapshot({ hints: nextHints });
    setHints(nextHints);
    setHintCells(cells);
    trackAnalyticsEvent('hint_used', { game_mode: mode });
    playSound('hint');
  };

  const foundCellColors = useMemo(
    () => buildFoundHighlights(foundWords, foundPaths).cellColors,
    [foundWords, foundPaths],
  );

  const background = useMemo(() => <>
    {!usesCategoryBackground && <NightPuzzleBackground />}
    {usesCategoryBackground && (
      <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="animals-background">
        <Image source={animalBackground ?? ANIMALS_BACKGROUND_SOURCE}
          style={[StyleSheet.absoluteFill, { width: '100%', height: '100%' }]}
          contentFit="cover" contentPosition="center" transition={0} accessible={false} />
      </View>
    )}
  </>, [usesCategoryBackground, animalBackground]);
  const isDaily = Boolean(daily);
  const isOnboarding = Boolean(onboarding);
  const categoryName = category.name;
  const leaveCurrentPuzzle = useCallback(() => {
    if (isDaily) {
      if (router.canGoBack()) router.back();
      else router.replace('/daily');
    } else if (isOnboarding) {
      router.replace('/');
    } else if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/categories');
    }
  }, [isDaily, isOnboarding, router]);
  const header = useMemo(() => <Header title={categoryName} onBack={() => requestExitPrompt(leaveCurrentPuzzle)} right={<CoinPill coins={coins} />} foregroundColor={usesCategoryBackground ? undefined : nightPuzzleColors.foreground} titleStyle={usesCategoryBackground ? undefined : [nightPuzzleTextStyle, getNightHeaderTitleStyle(width, height)]} />,
    [categoryName, leaveCurrentPuzzle, requestExitPrompt, coins, usesCategoryBackground, width, height]);
  const hintsEmpty = hints === 0;
  const allWordsFound = foundWords.length === puzzle.words.length;
  const hintFooter = useMemo(() => <View style={[styles.hintFooterRow, { paddingBottom: bottom }]}>
    <RewardedAdButton
      variant="bar"
      label="WATCH AD ·"
      loading={hintAd.loading}
      reward={`+${REWARDED_HINTS} HINTS`}
      status={hintAd.status}
      onDismiss={hintAd.dismiss}
      emphasized={hintsEmpty}
      disabled={allWordsFound}
      onPress={watchHintAd}
      accessibilityLabel={`Watch an ad for ${REWARDED_HINTS} extra hints`}
      testID="hint-rewarded-button"
      style={styles.hintAd}
    />
  </View>, [bottom, hintAd.loading, hintAd.status, hintAd.dismiss, hintsEmpty, allWordsFound, watchHintAd]);

  const finishingPreviousStep = Boolean(onboarding && completionStarted.current && requestedStep === onboardingStep - 1);
  const onboardingNeedsRedirect = onboardingStep < 6 && (!onboarding || requestedStep !== onboardingStep) && !finishingPreviousStep;
  const onboardingAlreadyFinished = onboardingStep === 6 && rawOnboardingStep !== undefined && !finishingPreviousStep;
  const resumedSameDaily = Boolean(initialSession && initialSession.route.dailyDate === rawDailyDate);
  const dailyWasPlayableAtEntry = useRef(Boolean(
    resumedSameDaily
      || (rawDailyDate !== undefined && isDailyDatePlayable(rawDailyDate) && !completedDailyPuzzles.includes(rawDailyDate)),
  ));
  const dailyNeedsRedirect = rawDailyDate !== undefined
    && (!daily || (!completionStarted.current
      && (!dailyWasPlayableAtEntry.current || completedDailyPuzzles.includes(rawDailyDate))));
  const categoryIndex = CATEGORIES.findIndex((item) => item.id === category.id);
  const lockedCategory = !onboarding && !daily && !isCategoryUnlocked(categoryIndex, completedLevels, CATEGORIES);
  const routeIsPlayable = !onboardingNeedsRedirect && !onboardingAlreadyFinished && !dailyNeedsRedirect && !lockedCategory;
  routeIsPlayableRef.current = routeIsPlayable;
  if (onboardingNeedsRedirect) {
    return <Redirect href={{ pathname: '/game', params: { onboardingStep: String(onboardingStep) } }} />;
  }
  if (onboardingAlreadyFinished) return <Redirect href="/categories" />;
  if (dailyNeedsRedirect) {
    return <Redirect href="/daily" />;
  }
  if (lockedCategory) return <Redirect href="/categories" />;

  const gameContent = <>
    <View style={styles.metaRow}><View><Text style={[styles.scoreLabel, { color: colors.mutedForeground }, nightTextStyle]}>SCORE</Text><Text style={[styles.score, { color: colors.foreground }, nightTextStyle]}>{score}</Text></View><View style={[styles.timerPill, { backgroundColor: mode === 'time' && timeLeft < 30 ? colors.accent : colors.card, borderColor: mode === 'time' && timeLeft < 30 ? colors.warning : colors.border }]}><Feather name="clock" size={16} color={mode === 'time' && timeLeft < 30 ? colors.warning : colors.primary} /><Text style={[styles.timerText, { color: mode === 'time' && timeLeft < 30 ? colors.warning : colors.foreground }]}>{formatTime(mode === 'time' ? timeLeft : elapsed)}</Text></View><Pressable accessible accessibilityRole="button" onPress={useHint} disabled={hints <= 0} accessibilityState={{ disabled: hints <= 0 }} accessibilityLabel={`Use hint, ${hints} ${hints === 1 ? 'hint' : 'hints'} left`} accessibilityHint="Highlights one unfound word and uses one hint" style={[styles.hintButton, { backgroundColor: colors.card, borderColor: colors.border }]} testID="hint-balance"><Feather name="zap" size={15} color={colors.primary} /><Text style={[styles.hintText, { color: colors.foreground }]}>{hints}</Text></Pressable></View>
    {onboarding && <Text style={[styles.tutorialHelp, { color: colors.mutedForeground }, nightTextStyle]}>
      {requestedStep === 0 ? 'Touch the first letter, drag in a straight line through a word below, then release.' : `Find all ${onboarding.words.length} words to earn 10 coins.`}
    </Text>}
    {daily && <Text style={[styles.tutorialHelp, { color: colors.mutedForeground }, nightTextStyle]}>Daily challenge · {rawDailyDate} · +20 coins</Text>}
    <View style={[styles.gridWrap, Platform.OS === 'web' ? styles.webGridWrap : undefined, { width: boardSize }]}><View style={[styles.grid, { borderColor: colors.border }]}><PuzzleGrid puzzle={puzzle} selectedCells={selectedCells} hintCells={hintCells} foundCellColors={foundCellColors} gridContentRef={gridContentRef} onLayout={refreshGridBounds} panHandlers={panResponder.panHandlers} /></View></View>
    <WordTargets words={puzzle.words} foundWords={foundWords} wordLabels={category.wordLabels} expandedWordCount={expandedWordCount} />
    {feedback !== 'idle' && <Text style={[styles.feedback, { color: feedback === 'bonus' ? colors.orange : colors.warning }]}>{feedback === 'bonus' ? '+5 bonus word' : 'That word is not on the list'}</Text>}
    {finishError && <SoftButton onPress={() => {
      setFinishError(false);
      completionWorkStarted.current = false;
      void finish(completionState.current ?? undefined);
    }}>{daily ? 'RETRY SAVING DAILY PUZZLE' : 'RETRY SAVING COMPLETED LEVEL'}</SoftButton>}
    {sessionSaveError && <>
      <Text style={[styles.sessionError, { color: colors.warning }]}>Puzzle progress could not be saved.</Text>
      <SoftButton onPress={() => {
        if (mode === 'time' && timeLeft === 0) void endTimeMode();
        else void persistCurrentSession().catch(() => setSessionSaveError(true));
      }}>{mode === 'time' && timeLeft === 0 ? 'RETRY ENDING PUZZLE' : 'RETRY SAVING PUZZLE'}</SoftButton>
    </>}
    {hintFooter}
  </>;

  return <Screen style={styles.screen}>
    {background}
    {header}
    <WebScrollableContent onScroll={refreshGridBounds}>{gameContent}</WebScrollableContent>
    <Modal transparent visible={exitPromptVisible} animationType="fade" onRequestClose={stayInPuzzle}>
      <View style={styles.dialogBackdrop}>
        <View style={styles.dialogCard} accessibilityViewIsModal>
          <Text style={styles.dialogTitle}>Leave this puzzle?</Text>
          <Text style={styles.dialogCopy}>Your progress will be saved before you leave.</Text>
          {exitPromptError && <Text style={styles.dialogError}>Could not save your progress. Stay here and try again.</Text>}
          <SoftButton onPress={stayInPuzzle}>Stay in Puzzle</SoftButton>
          <SoftButton onPress={() => { void confirmExitPuzzle(); }}>Leave Puzzle</SoftButton>
        </View>
      </View>
    </Modal>
  </Screen>;
}

const styles = StyleSheet.create({
  screen: { paddingHorizontal: GAME_PADDING, paddingBottom: 14 },
  gateScreen: { justifyContent: 'center', alignItems: 'center', padding: 24, gap: 14 },
  gateTitle: { color: homeColors.ink, fontFamily: 'Inter_700Bold', fontSize: 23, textAlign: 'center' },
  gateCopy: { color: homeColors.softInk, fontFamily: 'Inter_500Medium', fontSize: 15, lineHeight: 22, textAlign: 'center' },
  gateError: { color: '#9B3B2F', fontFamily: 'Inter_600SemiBold', fontSize: 13, textAlign: 'center' },
  dialogBackdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: 'rgba(13, 27, 31, 0.68)' },
  dialogCard: { width: '100%', maxWidth: 380, borderRadius: 24, padding: 22, gap: 12, backgroundColor: homeColors.background },
  dialogTitle: { color: homeColors.ink, fontFamily: 'Inter_700Bold', fontSize: 21, textAlign: 'center' },
  dialogCopy: { color: homeColors.softInk, fontFamily: 'Inter_500Medium', fontSize: 14, lineHeight: 21, textAlign: 'center' },
  dialogError: { color: '#9B3B2F', fontFamily: 'Inter_600SemiBold', fontSize: 13, textAlign: 'center' },
  sessionError: { fontFamily: 'Inter_600SemiBold', fontSize: 13, textAlign: 'center' },
  tutorialHelp: { fontFamily: 'Inter_500Medium', fontSize: 13, lineHeight: 18, marginBottom: 8 },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  scoreLabel: { fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 1 },
  score: { fontFamily: 'Inter_700Bold', fontSize: 27, marginTop: 2 },
  timerPill: { flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1, borderRadius: 18, paddingHorizontal: 13, paddingVertical: 10 },
  timerText: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  hintButton: { minWidth: 50, height: 42, borderRadius: 15, borderWidth: 1, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  hintText: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  gridWrap: { aspectRatio: 1, alignSelf: 'center' },
  webGridWrap: { flexShrink: 0 },
  grid: { flex: 1, borderWidth: 1, borderRadius: 18, overflow: 'hidden', padding: 3, backgroundColor: homeColors.tile },
  gridContent: { flex: 1 },
  webGridContent: { userSelect: 'none', touchAction: 'none' },
  gridRow: { flex: 1, flexDirection: 'row' },
  cell: { flex: 1, alignItems: 'center', justifyContent: 'center', borderWidth: 0.5 },
  letter: { fontFamily: 'Inter_700Bold', fontSize: 16 },
  listHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, marginBottom: 8 },
  listTitle: { fontFamily: 'Inter_700Bold', fontSize: 17 },
  progress: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  words: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, maxHeight: 88, overflow: 'hidden' },
  wordItem: { flexDirection: 'row', alignItems: 'center', gap: 5, width: '31%', minHeight: 22 },
  word: { fontFamily: 'Inter_600SemiBold', fontSize: 11 },
  feedback: { textAlign: 'center', fontFamily: 'Inter_600SemiBold', fontSize: 12, marginTop: 5 },
  hintFooterRow: { marginTop: 'auto', paddingTop: 10 },
  hintAd: { width: '100%', minHeight: 48 },
});