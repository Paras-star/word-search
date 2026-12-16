import AsyncStorage from '@react-native-async-storage/async-storage';

export const ANALYTICS_CONSENT_KEY = '@word-hunt/analytics-consent-v1';

export async function loadAnalyticsConsent(): Promise<boolean> {
  return (await AsyncStorage.getItem(ANALYTICS_CONSENT_KEY)) === 'granted';
}

export async function saveAnalyticsConsent(granted: boolean): Promise<void> {
  await AsyncStorage.setItem(ANALYTICS_CONSENT_KEY, granted ? 'granted' : 'denied');
}
