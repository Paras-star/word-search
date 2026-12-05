import React, { useEffect } from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { CATEGORIES, getCategory } from '@/data/categories';
import { isCategoryUnlocked } from '@/game/progression';
import { useGame } from '@/context/GameProvider';
import { prepareAnimalBackground } from '@/services/animalBackgroundPreparation';
import { playSound } from '@/services/audio';
import { useColors } from '@/hooks/useColors';

const BACKGROUND = require('../assets/images/backgrounds/mode-selection-background.png');
const CLASSIC = require('../assets/images/classic-mode-button.png');
const TIME_MODE = require('../assets/images/time-mode-button.png');
const CLASSIC_RATIO = 786 / 273;
const TIME_RATIO = 788 / 309;
const ENDLESS_BUTTON_HEIGHT = 60;

export default function ModeScreen() {
  const router = useRouter();
  const { categoryId } = useLocalSearchParams<{ categoryId?: string }>();
  const category = getCategory(categoryId);
  const colors = useColors();
  const { completedLevels, hydrated, onboardingStep } = useGame();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const top = Platform.OS === 'web' ? Math.max(67, insets.top) : insets.top;
  const bottom = Platform.OS === 'web' ? Math.max(34, insets.bottom) : insets.bottom;
  // Fit the two original image buttons and the additional Endless option together.
  const buttonWidth = Math.max(1, Math.min(480, width - 40,
    (height - top - bottom - ENDLESS_BUTTON_HEIGHT - 52) / (1 / CLASSIC_RATIO + 1 / TIME_RATIO)));
  useEffect(() => {
    if (!hydrated || onboardingStep < 6 || !categoryId) return;
    void prepareAnimalBackground().catch(error => {
      console.warn('[Word Hunt background] Animals preparation failed.', error);
    });
  }, [categoryId, hydrated, onboardingStep]);
  const start = (mode: 'classic' | 'time') => router.replace({ pathname: '/game', params: { categoryId: category.id, mode, seed: `${Date.now()}` } });
  const startEndless = () => router.replace('/endless');
  if (!hydrated) return null;
  if (onboardingStep < 6) {
    return <Redirect href={{ pathname: '/game', params: { onboardingStep: String(onboardingStep) } }} />;
  }
  const categoryIndex = CATEGORIES.findIndex((item) => item.id === categoryId);
  if (categoryId && !isCategoryUnlocked(categoryIndex, completedLevels, CATEGORIES)) {
    return <Redirect href="/categories" />;
  }
  if (!categoryId) {
    return <View style={styles.screen} testID="mode-selection">
      <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="mode-selection-background">
        <Image source={BACKGROUND} style={styles.fill} contentFit="cover" contentPosition="center"
          transition={0} accessible={false} />
      </View>
      <View style={[styles.globalContent, { paddingTop: top, paddingBottom: bottom }]}>
        <Text style={[styles.globalTitle, { color: colors.foreground }]}>CHOOSE YOUR MODE</Text>
        <Text style={[styles.globalSubtitle, { color: colors.mutedForeground }]}>Endless Hunt does not need a category.</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Play Endless Hunt"
          accessibilityHint="Start an endless word hunt without selecting a category"
          onPress={() => { playSound('tap'); startEndless(); }}
          style={({ pressed }) => [styles.endlessButton, styles.globalEndlessButton, { width: Math.max(1, Math.min(480, width - 40)), borderColor: colors.buttonBorder, backgroundColor: colors.card, opacity: pressed ? 0.85 : 1 }]}
          testID="endless-mode-button"
        >
          <Text style={[styles.endlessTitle, { color: colors.primary }]}>ENDLESS HUNT</Text>
          <Text style={[styles.endlessDescription, { color: colors.mutedForeground }]}>Find words. Keep the grid alive.</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Choose a category"
          onPress={() => { playSound('tap'); router.replace('/categories'); }}
          style={({ pressed }) => [styles.categoryButton, { opacity: pressed ? 0.75 : 1 }]}
          testID="choose-category-button"
        >
          <Text style={[styles.categoryButtonText, { color: colors.primary }]}>CHOOSE A CATEGORY</Text>
        </Pressable>
      </View>
    </View>;
  }
  return <View style={styles.screen} testID="mode-selection">
    <View pointerEvents="none" style={StyleSheet.absoluteFill} testID="mode-selection-background">
      <Image source={BACKGROUND} style={styles.fill} contentFit="cover" contentPosition="center"
        transition={0} accessible={false} />
    </View>
    <View style={[styles.content, { paddingTop: top, paddingBottom: bottom }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Play Classic"
        accessibilityHint="Start this category without a countdown"
        onPress={() => { playSound('tap'); start('classic'); }}
        style={({ pressed }) => [styles.button, { width: buttonWidth, aspectRatio: CLASSIC_RATIO, opacity: pressed ? 0.85 : 1 }]}
        testID="classic-mode-button">
        <Image source={CLASSIC} style={styles.fill} contentFit="contain" contentPosition="center"
          transition={0} accessible={false} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Play Time Mode"
        accessibilityHint="Start this category with the existing two-minute countdown"
        onPress={() => { playSound('tap'); start('time'); }}
        style={({ pressed }) => [styles.button, { width: buttonWidth, aspectRatio: TIME_RATIO, opacity: pressed ? 0.85 : 1 }]}
        testID="time-mode-button">
        <Image source={TIME_MODE} style={styles.fill} contentFit="contain" contentPosition="center"
          transition={0} accessible={false} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Play Endless Hunt"
        accessibilityHint="Start an endless word hunt without category targets or a countdown"
        onPress={() => { playSound('tap'); startEndless(); }}
        style={({ pressed }) => [styles.endlessButton, { width: buttonWidth, height: ENDLESS_BUTTON_HEIGHT, borderColor: colors.buttonBorder, backgroundColor: colors.card, opacity: pressed ? 0.85 : 1 }]}
        testID="endless-mode-button"
      >
        <Text style={[styles.endlessTitle, { color: colors.primary }]}>ENDLESS HUNT</Text>
        <Text style={[styles.endlessDescription, { color: colors.mutedForeground }]}>Find words. Keep the grid alive.</Text>
      </Pressable>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  fill: { width: '100%', height: '100%' },
  content: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16, paddingHorizontal: 20 },
  button: { flexShrink: 0 },
  endlessButton: { flexShrink: 0, borderWidth: 1, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  globalEndlessButton: { minHeight: 76 },
  endlessTitle: { fontFamily: 'Inter_700Bold', fontSize: 16, letterSpacing: 0.5, textAlign: 'center' },
  endlessDescription: { fontFamily: 'Inter_500Medium', fontSize: 12, marginTop: 3, textAlign: 'center' },
  globalContent: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 14, paddingHorizontal: 20 },
  globalTitle: { fontFamily: 'Inter_700Bold', fontSize: 22, textAlign: 'center' },
  globalSubtitle: { fontFamily: 'Inter_500Medium', fontSize: 14, textAlign: 'center', marginBottom: 8 },
  categoryButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 18 },
  categoryButtonText: { fontFamily: 'Inter_700Bold', fontSize: 13, letterSpacing: 0.5 },
});