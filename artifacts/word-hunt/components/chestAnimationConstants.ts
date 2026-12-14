export const CHEST_FRAME_COUNT = 73;
export const CHEST_FPS = 24;
export const CHEST_FRAME_SIZE = 384;
export const CHEST_DURATION_MS = 3042;
export const DUMPLING_REVEAL_MS = 2458;

export function getChestFrameIndex(elapsedMs: number): number {
  'worklet';
  return Math.min(CHEST_FRAME_COUNT - 1, Math.max(0, Math.floor(elapsedMs * CHEST_FPS / 1000)));
}
