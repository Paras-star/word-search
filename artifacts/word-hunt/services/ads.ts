// Web and other non-native runtimes remain fully playable without an ad SDK.
export const isAdsSupported = () => false;
export const canRequestAds = () => false;
export const isAdsReady = () => false;
export const canOpenPrivacyOptions = () => false;
export const showPrivacyOptions = async () => false;
export const isRewardedReady = () => false;
export const isRewardedLoading = () => false;
export const prepareAds = async () => {};
export const registerCompletedPuzzle = (_puzzleId: string) => {};
export type InterstitialTransition = {
  signal?: AbortSignal;
  canPresent?: () => boolean;
};
export type InterstitialResult = {
  status: 'skipped' | 'cancelled' | 'failed' | 'timed-out' | 'closed';
  reason: string;
  displayed: boolean;
  impression: boolean;
};
export const showInterstitialAtTransition = async (
  transition: InterstitialTransition = {},
): Promise<InterstitialResult> => {
  const cancelled = transition.signal?.aborted === true || transition.canPresent?.() === false;
  return {
    status: cancelled ? 'cancelled' : 'skipped',
    reason: cancelled ? 'transition-cancelled' : 'sdk-unavailable',
    displayed: false,
    impression: false,
  };
};
export const watchRewardedForCoins = async (_awardCoins: (amount: number) => Promise<void>):
  Promise<'earned' | 'closed' | 'unavailable' | 'save-failed'> => 'unavailable';
export const subscribeToAds = (_listener: () => void) => () => {};
export type WatchResult = 'earned' | 'closed' | 'unavailable' | 'save-failed' | 'cancelled';
export type RewardPlacement = 'home-coins' | 'puzzle-hints' | 'results-coins' | 'endless-hints' | 'endless-shuffle';
export const watchRewarded = async (
  _onEarned: () => void | boolean | Promise<void | boolean>,
  _placement: RewardPlacement = 'results-coins',
): Promise<WatchResult> => 'unavailable';