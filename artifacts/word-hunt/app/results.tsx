import React, { useEffect, useRef, useState } from 'react';
import { Image } from 'expo-image';
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import IntroCompletion from '@/components/IntroCompletion';
import DailyCompletion from '@/components/DailyCompletion';
import { CATEGORIES, getCategory } from '@/data/categories';
import { nextCategoryId } from '@/game/progression';
import { getOnboardingStep } from '@/game/onboarding';
import { parseLocalDateKey } from '@/game/daily';
import { formatTime } from '@/game/scoring';
import { homeColors } from '@/constants/homePalette';
import { useGame } from '@/context/GameProvider';
import {
  isAdsSupported, isRewardedReady, prepareAds,
  subscribeToAds, watchRewardedForCoins,
} from '@/services/ads';
import { REWARDED_COINS } from '@/services/adConfig';
import { logAd } from '@/services/adDiagnostics';
import { warmNightBackground } from '@/services/nightBackgroundPreparation';

const BACKGROUND = require('../assets/images/backgrounds/mode-selection-background.png');
const NICE_WORK = require('../assets/images/Nice Work.png');
const NEXT_PANEL = require('../assets/images/Next Panel.png');
const HOME_PANEL = require('../assets/images/Home Panel.png');
const NICE_WORK_RATIO = 654 / 382;
const NEXT_PANEL_RATIO = 956 / 261;
const HOME_PANEL_RATIO = 941 / 265;

function StatCell({
  label, value, testID, cellWidth, borderRight, borderBottom, onPress, disabled, visualOnly,
}: {
  label: string; value: string; testID: string; cellWidth: '50%' | '33.333%'; borderRight?: boolean; borderBottom?: boolean;
  onPress?: () => void; disabled?: boolean; visualOnly?: boolean;
}) {
  const isAction = !!onPress || !!visualOnly;
  const content = <>
    <Text style={styles.label} numberOfLines={2}>{label}</Text>
    <Text style={[styles.value, isAction && !visualOnly && styles.adValue]} numberOfLines={1} adjustsFontSizeToFit testID={testID}>{value}</Text>
  </>;
  const cellStyle = [
    styles.stat,
    { width: cellWidth },
    borderRight && styles.dividerRight,
    borderBottom && styles.dividerBottom,
    isAction && styles.adCell,
  ];
  if (isAction) {
    return <Pressable accessibilityRole="button" accessibilityLabel={`${label}, ${value}`}
      accessibilityState={{ disabled: !!disabled || !!visualOnly }} disabled={!!disabled || !!visualOnly}
      onPress={visualOnly ? undefined : onPress}
      style={({ pressed }) => [...cellStyle, disabled && !visualOnly && styles.disabled, pressed && !disabled && !visualOnly && styles.pressed]}
      testID={testID === 'watch-rewarded-ad-value' ? 'watch-rewarded-ad' : `${testID}-button`}>
      {content}
    </Pressable>;
  }
  return <View style={cellStyle} accessible accessibilityLabel={`${label} ${value}`} testID={`${testID}-stat`}>
    {content}
  </View>;
}

export default function ResultsScreen() {
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { awardCoins, completedDailyPuzzles, onboardingStep } = useGame();
  const params = useLocalSearchParams<{ categoryId?: string; mode?: string; score?: string; time?: string; gameOver?: string; onboardingStep?: string; dailyDate?: string; puzzleId?: string }>();
  const isOnboardingRoute = params.onboardingStep !== undefined;
  const isDailyRoute = params.dailyDate !== undefined;
  const resultStep = isOnboardingRoute ? Number(params.onboardingStep) : null;
  const onboarding = resultStep !== null && Number.isInteger(resultStep) ? getOnboardingStep(resultStep) : undefined;
  const category = getCategory(params.categoryId);
  const gameOver = params.gameOver === '1';
  const nextId = nextCategoryId(category.id, CATEGORIES);
  const navigating = useRef(false);
  const [rewardedReady, setRewardedReady] = useState(false);
  const [watching, setWatching] = useState(false);
  const [adMessage, setAdMessage] = useState('');
  const adsSupported = !isOnboardingRoute && !isDailyRoute && isAdsSupported();
  const showRewardedPanel = adsSupported || Platform.OS === 'web';
  const top = Platform.OS === 'web' ? Math.max(67, insets.top) : insets.top;
  const bottom = Platform.OS === 'web' ? Math.max(34, insets.bottom) : insets.bottom;
  const contentWidth = Math.max(1, Math.min(430, width - insets.left - insets.right - 32));
  const availableHeight = Math.max(1, height - top - bottom - 32);
  const gap = Math.min(16, Math.max(9, availableHeight * 0.022));
  const artworkWidth = Math.min(contentWidth * 0.9, 360);
  const buttonWidth = Math.max(1, Math.min(contentWidth * 0.84, 340));

  useEffect(() => {
    if (onboarding && resultStep === onboardingStep - 1 && getOnboardingStep(onboardingStep)) {
      warmNightBackground();
    }
  }, [onboarding, resultStep, onboardingStep]);

  useEffect(() => {
    if (Platform.OS === 'web' || isOnboardingRoute || isDailyRoute || onboardingStep < 6) return;
    const update = () => setRewardedReady(isRewardedReady());
    const unsubscribe = subscribeToAds(update);
    void prepareAds().then(update);
    return unsubscribe;
  }, [gameOver, isOnboardingRoute, isDailyRoute, onboardingStep, params.puzzleId]);

  const proceed = (destination: '/' | { pathname: '/mode'; params: { categoryId: string } }) => {
    if (navigating.current) return;
    navigating.current = true;
    const navigate = () => {
      logAd('results-navigation', { gameOver, independentOfAdReward: true });
      router.replace(destination);
    };
    navigate();
  };
  const watchAd = async () => {
    if (watching || !isRewardedReady()) return;
    setWatching(true);
    setAdMessage('');
    try {
      const result = await watchRewardedForCoins(awardCoins);
      setAdMessage(result === 'earned' ? `+${REWARDED_COINS} coins saved!`
        : result === 'save-failed' ? 'Ad finished, but coins could not be saved.'
          : result === 'closed' ? 'No coins earned. You can keep playing.' : 'No ad is available right now.');
    } catch {
      setAdMessage('The ad could not be completed. No coins were added.');
    } finally {
      setWatching(false);
    }
  };
  if (onboardingStep < 6 && !isOnboardingRoute) {
    return <Redirect href={{ pathname: '/game', params: { onboardingStep: String(onboardingStep) } }} />;
  }
  if (isOnboardingRoute) {
    if (!onboarding || resultStep !== onboardingStep - 1) return <Redirect href="/" />;
    const next = getOnboardingStep(onboardingStep);
    return <IntroCompletion onNext={() => {
      if (next) warmNightBackground();
      router.replace(next
        ? { pathname: '/game', params: { onboardingStep: String(onboardingStep) } }
        : { pathname: '/mode', params: { categoryId: 'animals' } });
    }}
      onHome={() => router.replace('/')} />;
  }
  if (isDailyRoute) {
    if (!params.dailyDate || !parseLocalDateKey(params.dailyDate) || !completedDailyPuzzles.includes(params.dailyDate)) {
      return <Redirect href="/daily" />;
    }
    return <DailyCompletion
      date={params.dailyDate}
      score={params.score ?? '0'}
      time={formatTime(Number(params.time ?? 0))}
      onCalendar={() => router.canGoBack() ? router.back() : router.replace('/daily')}
      onHome={() => router.replace('/')}
    />;
  }
  return <View style={styles.screen} testID="level-completion-screen">
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="level-completion-background">
      <Image source={BACKGROUND} style={styles.fill} contentFit="cover" contentPosition="center" transition={0} accessible={false} />
    </View>
    <ScrollView style={styles.scrollSurface} showsVerticalScrollIndicator={false}
      contentContainerStyle={[styles.scroll, {
        paddingTop: top + 16, paddingBottom: bottom + 16,
        paddingLeft: insets.left + 16, paddingRight: insets.right + 16,
      }]} testID="level-completion-content">
      <View style={[styles.main, { width: contentWidth, gap }]}>
        {gameOver
          ? <Text style={styles.gameOverTitle} accessibilityRole="header">Good try</Text>
          : <Image source={NICE_WORK} style={{ width: artworkWidth, aspectRatio: NICE_WORK_RATIO }}
            contentFit="contain" transition={0} accessible={false} testID="level-completion-nice-work" />}
        <Text style={styles.copy} testID="level-completion-copy">
          {gameOver ? 'The clock ran out before the hunt was complete.' : `${category.name} is cleared. Your next level is ready when you are.`}
        </Text>
        <View style={[styles.stats, showRewardedPanel ? styles.twoColumnStats : styles.threeColumnStats]} testID="level-completion-stats">
          <StatCell label="FINAL SCORE" value={params.score ?? '0'} testID="result-score" cellWidth={showRewardedPanel ? '50%' : '33.333%'}
            borderRight borderBottom={showRewardedPanel} />
          <StatCell label="SESSION DURATION" value={formatTime(Number(params.time ?? 0))} testID="result-time" cellWidth={showRewardedPanel ? '50%' : '33.333%'}
            borderBottom={showRewardedPanel} />
          <StatCell label="COINS EARNED" value={gameOver ? '+0' : '+50'} testID="result-coins" cellWidth={showRewardedPanel ? '50%' : '33.333%'}
            borderRight={showRewardedPanel} />
          {showRewardedPanel && <StatCell label="WATCH AD" value={`+${REWARDED_COINS} COINS`}
            testID="watch-rewarded-ad-value" cellWidth="50%"
            onPress={adsSupported ? () => void watchAd() : undefined}
            disabled={adsSupported ? !rewardedReady || watching : true}
            visualOnly={!adsSupported} />}
        </View>
        {adMessage ? <Text style={styles.adMessage} accessibilityLiveRegion="polite">{adMessage}</Text> : null}
      </View>
      <View style={[styles.buttons, { gap, marginTop: gap * 0.5 }]}>
        {!gameOver && nextId && <Pressable accessibilityRole="button" accessibilityLabel="Next level"
          onPress={() => proceed({ pathname: '/mode', params: { categoryId: nextId } })}
          style={({ pressed }) => [styles.panelButton, { width: buttonWidth, aspectRatio: NEXT_PANEL_RATIO },
            pressed && styles.pressed]} testID="results-next">
          <Image source={NEXT_PANEL} style={styles.fill} contentFit="contain" transition={0} accessible={false} />
        </Pressable>}
        <Pressable accessibilityRole="button" accessibilityLabel="Home" onPress={() => proceed('/')}
          style={({ pressed }) => [styles.panelButton, { width: buttonWidth, aspectRatio: HOME_PANEL_RATIO },
            pressed && styles.pressed]} testID="results-home">
          <Image source={HOME_PANEL} style={styles.fill} contentFit="contain" transition={0} accessible={false} />
        </Pressable>
      </View>
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: homeColors.background },
  scrollSurface: { flex: 1, backgroundColor: 'transparent' },
  fill: { width: '100%', height: '100%' },
  scroll: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  main: { alignItems: 'center' },
  gameOverTitle: { color: homeColors.ink, fontFamily: 'Inter_700Bold', fontSize: 30, textAlign: 'center' },
  copy: { color: homeColors.softInk, fontFamily: 'Inter_500Medium', textAlign: 'center', lineHeight: 21, fontSize: 14, maxWidth: 340 },
  stats: {
    alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap',
    backgroundColor: homeColors.goldSoft, borderColor: homeColors.gold, borderWidth: 2,
    borderRadius: 18, overflow: 'hidden',
  },
  twoColumnStats: { maxWidth: 400 },
  threeColumnStats: { maxWidth: 430 },
  stat: { minHeight: 74, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 5, paddingVertical: 9 },
  label: { color: homeColors.softInk, fontFamily: 'Inter_700Bold', fontSize: 10, letterSpacing: 0.65, textAlign: 'center' },
  value: { color: homeColors.ink, fontFamily: 'Inter_700Bold', fontSize: 21, textAlign: 'center' },
  dividerRight: { borderRightWidth: 1, borderRightColor: homeColors.tileBorder },
  dividerBottom: { borderBottomWidth: 1, borderBottomColor: homeColors.tileBorder },
  adCell: { backgroundColor: homeColors.goldSoft },
  adValue: { fontSize: 17, color: homeColors.teal },
  disabled: { opacity: 0.56 },
  pressed: { opacity: 0.84, transform: [{ scale: 0.985 }] },
  adMessage: { color: homeColors.softInk, fontFamily: 'Inter_500Medium', fontSize: 12, textAlign: 'center' },
  buttons: { alignItems: 'center', flexShrink: 0 },
  panelButton: { minHeight: 48, flexShrink: 0 },
});