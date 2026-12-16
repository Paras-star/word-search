import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAnalyticsConsent } from '@/context/AnalyticsConsentProvider';
import { homeColors } from '@/constants/homePalette';
import { INFORMATION_LINKS, openInformationLink } from '@/services/informationLinks';
import { completeFirstLaunchAcceptance, loadTermsAcceptance } from '@/services/firstLaunchAcceptanceStorage';

const PRIVACY_LINK = INFORMATION_LINKS.find((link) => link.id === 'privacy-policy')!;
const TERMS_LINK = INFORMATION_LINKS.find((link) => link.id === 'terms-of-service')!;

export function FirstLaunchTermsGate({ children }: { children: React.ReactNode }) {
  const analytics = useAnalyticsConsent();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [acceptanceLoaded, setAcceptanceLoaded] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const acceptanceInFlight = useRef(false);

  useEffect(() => {
    let active = true;
    void loadTermsAcceptance().then((saved) => {
      if (!active) return;
      setAccepted(saved);
      setAcceptanceLoaded(true);
    }).catch(() => {
      if (!active) return;
      setError('We could not check your saved acceptance. Please accept to continue.');
      setAcceptanceLoaded(true);
    });
    return () => { active = false; };
  }, []);

  const acceptTerms = useCallback(async () => {
    if (acceptanceInFlight.current || saving || !analytics.hydrated) return;
    acceptanceInFlight.current = true;
    setSaving(true);
    setError(null);
    const completed = await completeFirstLaunchAcceptance(() => analytics.setGranted(true));
    if (completed) {
      setAccepted(true);
    } else {
      setError(analytics.error ?? 'Your choice could not be saved. Please try again.');
    }
    acceptanceInFlight.current = false;
    setSaving(false);
  }, [analytics, saving]);

  if (!acceptanceLoaded || !analytics.hydrated) {
    return (
      <View style={styles.loading} testID="first-launch-gate-loading">
        <ActivityIndicator color={homeColors.teal} />
      </View>
    );
  }
  if (accepted) return <>{children}</>;

  const topInset = Platform.OS === 'web' ? Math.max(insets.top, 67) : insets.top;
  const bottomInset = Platform.OS === 'web' ? Math.max(insets.bottom, 34) : insets.bottom;
  const availableHeight = Math.max(1, height - topInset - bottomInset - 24);

  return (
    <View
      style={[
        styles.backdrop,
        {
          paddingTop: topInset + 12,
          paddingBottom: bottomInset + 12,
          paddingLeft: Math.max(16, insets.left + 12),
          paddingRight: Math.max(16, insets.right + 12),
        },
      ]}
      testID="first-launch-terms-gate"
    >
      <View
        style={[styles.card, { maxHeight: availableHeight }]}
        accessibilityViewIsModal
        accessibilityLabel="Welcome to Word Hunt"
      >
        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator
        >
          <Text style={styles.title} accessibilityRole="header">Welcome to Word Hunt</Text>
          <Text style={styles.intro}>
            Before you begin, please take a moment to review our Terms and Conditions and how we use game analytics.
          </Text>

          <View style={styles.section}>
            <Text style={styles.sectionTitle} accessibilityRole="header">Terms and Conditions</Text>
            <Text style={styles.body}>
              By playing Word Hunt, you agree to use the game for personal entertainment, respect its content and intellectual property, and follow the applicable terms of use.
            </Text>
            <View style={styles.links}>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel="Terms and Conditions"
                testID="first-launch-terms-link"
                onPress={() => { void openInformationLink(TERMS_LINK); }}
                hitSlop={6}
              >
                <Text style={styles.link}>Terms and Conditions</Text>
              </Pressable>
              <Text style={styles.linkSeparator} accessibilityElementsHidden>·</Text>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel="Privacy Policy"
                testID="first-launch-privacy-link"
                onPress={() => { void openInformationLink(PRIVACY_LINK); }}
                hitSlop={6}
              >
                <Text style={styles.link}>Privacy Policy</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.section}>
            <Text style={styles.sectionTitle} accessibilityRole="header">Game Analytics</Text>
            <Text style={styles.body}>
              We use PostHog to understand how players interact with Word Hunt and improve the game.
            </Text>
            <Text style={styles.body}>This may include:</Text>
            <View style={styles.bullets}>
              <Text style={styles.body}>• Game modes played and puzzles completed.</Text>
              <Text style={styles.body}>• Hints, coins and dumpling rewards used or earned.</Text>
              <Text style={styles.body}>• Gameplay duration and session activity.</Text>
              <Text style={styles.body}>• Basic app and device information.</Text>
            </View>
            <Text style={styles.body}>
              Analytics uses pseudonymous identifiers rather than your name or email address. Session Replay is disabled.
            </Text>
            <Text style={styles.body}>
              You can manage analytics preferences in Settings. Previously queued events may still be delivered.
            </Text>
          </View>
        </ScrollView>

        <View style={styles.footer}>
          {error && <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Accept Terms and Conditions"
            disabled={saving || !analytics.hydrated}
            onPress={() => { void acceptTerms(); }}
            testID="accept-terms-button"
            style={({ pressed }) => [
              styles.acceptButton,
              pressed && !saving && styles.acceptPressed,
              (saving || !analytics.hydrated) && styles.acceptDisabled,
            ]}
          >
            <Text style={styles.acceptText}>
              {saving ? 'Saving…' : 'Accept Terms and Conditions'}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: homeColors.background,
  },
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(21,61,72,0.48)',
  },
  card: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: homeColors.tileBorder,
    backgroundColor: homeColors.background,
    overflow: 'hidden',
    shadowColor: homeColors.ink,
    shadowOpacity: 0.16,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 10,
  },
  scroll: { flexShrink: 1 },
  content: { padding: 22, gap: 18 },
  title: {
    color: homeColors.ink,
    fontFamily: 'Inter_700Bold',
    fontSize: 23,
    lineHeight: 29,
    textAlign: 'center',
  },
  intro: {
    color: homeColors.softInk,
    fontFamily: 'Inter_400Regular',
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
  },
  section: {
    borderTopWidth: 1,
    borderTopColor: homeColors.tileBorder,
    paddingTop: 14,
    gap: 9,
  },
  sectionTitle: {
    color: homeColors.ink,
    fontFamily: 'Inter_700Bold',
    fontSize: 16,
    lineHeight: 22,
  },
  body: {
    color: homeColors.softInk,
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
    lineHeight: 19,
  },
  bullets: { gap: 4, paddingLeft: 4 },
  links: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  link: {
    minHeight: 32,
    textAlignVertical: 'center',
    color: homeColors.teal,
    fontFamily: 'Inter_600SemiBold',
    fontSize: 13,
    textDecorationLine: 'underline',
  },
  linkSeparator: { color: homeColors.gold, fontSize: 14 },
  footer: {
    flexShrink: 0,
    borderTopWidth: 1,
    borderTopColor: homeColors.tileBorder,
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 16,
    gap: 10,
    backgroundColor: homeColors.background,
  },
  error: {
    color: homeColors.gold,
    fontFamily: 'Inter_500Medium',
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
  },
  acceptButton: {
    minHeight: 52,
    borderRadius: 15,
    backgroundColor: homeColors.teal,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  acceptPressed: { opacity: 0.84 },
  acceptDisabled: { opacity: 0.55 },
  acceptText: {
    color: homeColors.tile,
    fontFamily: 'Inter_700Bold',
    fontSize: 14,
    textAlign: 'center',
  },
});
