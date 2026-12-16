import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SoftButton } from '@/components/GameUI';
import { VolumeSlider } from '@/components/VolumeSlider';
import { homeColors } from '@/constants/homePalette';
import { useAudioSettings } from '@/hooks/useAudioSettings';
import { useAnalyticsConsent } from '@/context/AnalyticsConsentProvider';
import { retryAudioSettingsSave, setAudioVolume } from '@/services/audioSettings';
import { INFORMATION_LINKS, openInformationLink } from '@/services/informationLinks';

export function AudioSettingsModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { musicVolume, soundEffectsVolume, hydrated, saving, error } = useAudioSettings();
  const analytics = useAnalyticsConsent();
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.backdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Dismiss settings" />
      <View style={styles.card} accessibilityViewIsModal>
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator>
        <Text style={styles.title} accessibilityRole="header">Settings</Text>
        <Text style={styles.sectionTitle} accessibilityRole="header">Audio Settings</Text>
        <VolumeSlider testID="music-volume-slider" icon="🎵" label="Background Music" value={musicVolume} disabled={!hydrated} onChange={(v) => setAudioVolume('musicVolume', v)} />
        <VolumeSlider testID="sound-effects-volume-slider" icon="🔊" label="Game Sounds" value={soundEffectsVolume} disabled={!hydrated} onChange={(v) => setAudioVolume('soundEffectsVolume', v)} />
        <View style={styles.status} accessibilityLiveRegion="polite">
          {!hydrated ? <Text style={styles.statusText}>Loading settings…</Text>
            : error ? <View style={styles.errorRow}><Text style={[styles.statusText, styles.errorText]}>{error}</Text>
              <Pressable onPress={retryAudioSettingsSave} accessibilityRole="button" accessibilityLabel="Retry saving" testID="settings-retry-button" hitSlop={8} style={styles.retry}><Text style={styles.retryText}>RETRY</Text></Pressable></View>
            : saving ? <Text style={styles.statusText}>Saving…</Text> : <Text style={styles.statusText}> </Text>}
        </View>
        <View style={styles.information}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Information &amp; Support</Text>
          {INFORMATION_LINKS.map((link) => (
            <Pressable
              key={link.id}
              accessibilityRole="link"
              accessibilityLabel={link.label}
              accessibilityHint={link.id === 'support' ? 'Opens your email app' : 'Opens in your browser'}
              testID={`settings-${link.id}-link`}
              onPress={() => { void openInformationLink(link); }}
              style={({ pressed }) => [styles.linkRow, pressed && styles.linkPressed]}
            >
              <Text style={styles.linkText}>{link.label}</Text>
              <Text style={styles.linkArrow} importantForAccessibility="no">›</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.analyticsSection}>
          <Text style={styles.sectionTitle} accessibilityRole="header">Usage Analytics</Text>
          <View style={styles.analyticsRow}>
            <View style={styles.analyticsCopy}>
              <Text style={styles.analyticsLabel}>Share game activity</Text>
              <Text style={styles.analyticsDescription}>
                Optional and off by default. No name, email, or account is required. Events may be linked by a persistent pseudonymous ID. You can turn analytics off at any time. Events already queued while offline may still be sent after opt-out.
              </Text>
            </View>
            <Switch
              value={analytics.granted}
              disabled={!analytics.hydrated || analytics.saving}
              onValueChange={(value) => { void analytics.setGranted(value); }}
              accessibilityLabel="Share game activity analytics"
              testID="analytics-consent-switch"
              trackColor={{ false: homeColors.tileBorder, true: homeColors.tealBorder }}
              thumbColor={analytics.granted ? homeColors.teal : homeColors.softInk}
            />
          </View>
          <Text style={styles.analyticsStatus} accessibilityLiveRegion="polite" testID="analytics-consent-status">
            {analytics.error
              ?? (!analytics.hydrated ? 'Loading analytics preference…'
                : analytics.saving ? 'Saving preference…'
                  : analytics.granted ? 'Analytics on. Change this choice any time.'
                    : 'Analytics off. This choice is separate from ad privacy settings.')}
          </Text>
        </View>
        <SoftButton onPress={onClose} suppressClickSound testID="settings-close-button" accessibilityLabel="Close settings" style={styles.close}>CLOSE</SoftButton>
        </ScrollView>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(21,61,72,0.45)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  card: { width: '100%', maxWidth: 400, maxHeight: '90%', borderRadius: 24, borderWidth: 1, borderColor: homeColors.tileBorder, backgroundColor: homeColors.background, overflow: 'hidden' },
  content: { padding: 22, gap: 14 },
  title: { color: homeColors.ink, fontFamily: 'Inter_700Bold', fontSize: 22, textAlign: 'center' },
  sectionTitle: { color: homeColors.ink, fontFamily: 'Inter_700Bold', fontSize: 16 },
  information: { borderTopWidth: 1, borderTopColor: homeColors.tileBorder, paddingTop: 16, gap: 10 },
  analyticsSection: { borderTopWidth: 1, borderTopColor: homeColors.tileBorder, paddingTop: 16, gap: 10 },
  analyticsRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  analyticsCopy: { flex: 1, gap: 4 },
  analyticsLabel: { color: homeColors.ink, fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  analyticsDescription: { color: homeColors.softInk, fontFamily: 'Inter_400Regular', fontSize: 12, lineHeight: 17 },
  analyticsStatus: { minHeight: 18, color: homeColors.softInk, fontFamily: 'Inter_500Medium', fontSize: 12, lineHeight: 17 },
  linkRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: homeColors.tileBorder, backgroundColor: homeColors.tile },
  linkPressed: { opacity: 0.7 },
  linkText: { flex: 1, color: homeColors.teal, fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  linkArrow: { color: homeColors.teal, fontSize: 22 },
  status: { minHeight: 28, justifyContent: 'center', alignItems: 'center' },
  statusText: { color: homeColors.softInk, fontFamily: 'Inter_500Medium', fontSize: 13 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  errorText: { flex: 1, color: homeColors.gold },
  retry: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  retryText: { color: homeColors.teal, fontFamily: 'Inter_700Bold', fontSize: 13 },
  close: { backgroundColor: homeColors.tile, borderColor: homeColors.tealBorder },
});
