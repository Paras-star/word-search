import React from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { homeColors } from '@/constants/homePalette';
import type { EndlessSessionResult } from '@/game/endlessSession';
import { playSound } from '@/services/audio';

const BACKGROUND = require('../assets/images/backgrounds/mode-selection-background.png');
const NICE_WORK = require('../assets/images/Nice Work.png');
const HOME = require('../assets/images/Home Panel.png');
const PANEL_RATIO = 654 / 382;
const HOME_RATIO = 941 / 265;
const STATS_HEIGHT = 112;

function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}:${String(remainder).padStart(2, '0')}`;
}

function Stat({ label, value, testID }: { label: string; value: string; testID: string }) {
  return <View style={styles.stat} accessible accessibilityLabel={`${label} ${value}`} testID={`${testID}-stat`}>
    <Text style={styles.statLabel} numberOfLines={1} adjustsFontSizeToFit>{label}</Text>
    <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit testID={testID}>{value}</Text>
  </View>;
}

export default function EndlessCompletion({ result, onHome }: {
  result: EndlessSessionResult;
  onHome: () => void;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const top = Platform.OS === 'web' ? Math.max(67, insets.top) : insets.top;
  const bottom = Platform.OS === 'web' ? Math.max(34, insets.bottom) : insets.bottom;
  const availableHeight = Math.max(1, height - top - bottom - 32);
  const gap = Math.min(20, Math.max(10, availableHeight * 0.025));
  const contentWidth = Math.max(1, Math.min(480, width - insets.left - insets.right - 32));
  const stackHeightPerPanelWidth = 1 / PANEL_RATIO + 0.82 / HOME_RATIO;
  const panelWidth = Math.max(1, Math.min(
    contentWidth,
    (availableHeight - STATS_HEIGHT - gap * 2) / stackHeightPerPanelWidth,
  ));

  return <View style={styles.screen} testID="endless-completion">
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="endless-completion-background">
      <Image source={BACKGROUND} style={styles.fill} contentFit="cover"
        contentPosition="center" transition={0} accessible={false} />
    </View>
    <View style={[styles.content, {
      paddingTop: top + 16,
      paddingBottom: bottom + 16,
      paddingLeft: insets.left + 16,
      paddingRight: insets.right + 16,
      gap,
    }]} testID="endless-completion-content">
      <View style={[styles.main, { gap }]} testID="endless-completion-main">
        <Image source={NICE_WORK} style={{ width: panelWidth, aspectRatio: PANEL_RATIO }}
          contentFit="contain" contentPosition="center" transition={0} accessible={false}
          testID="endless-completion-nice-work" />
        <View style={[styles.statsPanel, { width: panelWidth * 0.94, height: STATS_HEIGHT }]}
          testID="endless-completion-stats">
          <View style={styles.statsRow}>
            <Stat label="FINAL SCORE" value={String(result.stats.score)} testID="endless-completion-score" />
            <View style={styles.verticalDivider} />
            <Stat label="WORDS DISCOVERED" value={String(result.stats.wordsDiscovered)}
              testID="endless-completion-words" />
          </View>
          <View style={styles.horizontalDivider} />
          <View style={styles.statsRow}>
            <Stat label="LONGEST WORD" value={result.stats.longestWord || '—'}
              testID="endless-completion-longest" />
            <View style={styles.verticalDivider} />
            <Stat label="SESSION DURATION" value={formatDuration(result.durationSeconds)}
              testID="endless-completion-duration" />
          </View>
        </View>
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="Home"
        onPress={() => { playSound('tap'); onHome(); }}
        style={({ pressed }) => [styles.homeButton, {
          width: panelWidth * 0.82,
          aspectRatio: HOME_RATIO,
          opacity: pressed ? 0.85 : 1,
        }]} testID="endless-completion-home">
        <Image source={HOME} style={styles.fill} contentFit="contain"
          contentPosition="center" transition={0} accessible={false} />
      </Pressable>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  fill: { width: '100%', height: '100%' },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  main: { alignItems: 'center' },
  statsPanel: {
    borderWidth: 2,
    borderColor: homeColors.gold,
    borderRadius: 18,
    backgroundColor: homeColors.goldSoft,
    paddingVertical: 8,
    paddingHorizontal: 6,
  },
  statsRow: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  stat: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', gap: 3, paddingHorizontal: 3 },
  statLabel: {
    color: homeColors.softInk,
    fontFamily: 'Inter_700Bold',
    fontSize: 9,
    letterSpacing: 0.45,
    textAlign: 'center',
  },
  statValue: { color: homeColors.ink, fontFamily: 'Inter_700Bold', fontSize: 20, textAlign: 'center' },
  verticalDivider: { width: 1, alignSelf: 'stretch', backgroundColor: homeColors.tileBorder },
  horizontalDivider: { height: 1, backgroundColor: homeColors.tileBorder },
  homeButton: { flexShrink: 0 },
});
