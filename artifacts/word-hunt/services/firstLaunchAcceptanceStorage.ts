import AsyncStorage from '@react-native-async-storage/async-storage';

export const TERMS_ACCEPTANCE_KEY = '@word-hunt/terms-acceptance-v1';

export async function loadTermsAcceptance(): Promise<boolean> {
  return (await AsyncStorage.getItem(TERMS_ACCEPTANCE_KEY)) === 'accepted';
}

export async function saveTermsAcceptance(accepted: boolean): Promise<void> {
  await AsyncStorage.setItem(TERMS_ACCEPTANCE_KEY, accepted ? 'accepted' : 'pending');
}

export async function completeFirstLaunchAcceptance(
  enableAnalyticsConsent: () => Promise<boolean>,
): Promise<boolean> {
  try {
    await saveTermsAcceptance(true);
    if (await enableAnalyticsConsent()) return true;
  } catch {
    // Keep the notice pending if the separate analytics preference could not save.
  }
  try {
    await saveTermsAcceptance(false);
  } catch {
    // The gate remains visible for this run; retrying is still safe.
  }
  return false;
}
