// Browser fallback retains the supplied sprite sheets; native uses individually
// cropped frames so Android never needs to translate a clipped oversized view.
export { CHEST_ATLASES } from './chestAnimationAtlases';
export { CHEST_FRONT, CHEST_CLOSED } from './chestAnimationAssets';
export {
  CHEST_FRAME_COUNT, CHEST_FPS, CHEST_FRAME_SIZE, CHEST_DURATION_MS, DUMPLING_REVEAL_MS,
} from './chestAnimationConstants';