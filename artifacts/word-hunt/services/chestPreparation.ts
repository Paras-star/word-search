import { Image, type ImageRef } from 'expo-image';
import { DUMPLINGS } from '@/data/dumplings';
import { CHEST_FRONT } from '@/components/chestAnimationAssets';
import { CHEST_FRAME_SOURCES } from '@/components/chestFrameSources';

export type PreparedChest = {
  frames: ImageRef[];
  front: ImageRef;
  dumplings: ReadonlyMap<string, ImageRef>;
};

// Strong ImageRef ownership keeps decoded native bitmaps alive across routes.
// Downloads/prefetch alone do NOT guarantee a decoded image is ready.
let prepared: PreparedChest | null = null;
let pending: Promise<PreparedChest> | null = null;

export function getPreparedChest(): PreparedChest | null { return prepared; }

export function prepareChestAssets(): Promise<PreparedChest> {
  if (prepared) return Promise.resolve(prepared);
  if (pending) return pending;
  pending = (async () => {
    // Load one pre-cropped frame at a time. Native playback switches between
    // decoded images instead of translating oversized atlases through clips.
    const lanes = await Promise.allSettled([
      (async () => {
        const frames: ImageRef[] = [];
        for (const source of CHEST_FRAME_SOURCES) frames.push(await Image.loadAsync(source));
        return frames;
      })(),
      (async () => {
        const front = await Image.loadAsync(CHEST_FRONT);
        const dumplings = new Map<string, ImageRef>();
        // Preserve the existing 384px cap and exactly one cached ref per reward.
        for (const d of DUMPLINGS) {
          dumplings.set(d.id, await Image.loadAsync(d.asset as number, { maxWidth: 384, maxHeight: 384 }));
        }
        return { front, dumplings };
      })(),
    ]);
    const [frameLane, rewardLane] = lanes;
    if (frameLane.status === 'rejected') throw frameLane.reason;
    if (rewardLane.status === 'rejected') throw rewardLane.reason;
    const frames = frameLane.value;
    const { front, dumplings } = rewardLane.value;
    prepared = { frames, front, dumplings };
    return prepared;
  })().catch(error => {
    pending = null;
    throw error;
  });
  return pending;
}