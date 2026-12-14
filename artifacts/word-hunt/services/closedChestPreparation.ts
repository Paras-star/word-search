import { Image, type ImageRef } from 'expo-image';
import { CHEST_CLOSED } from '@/components/chestAnimationAssets';

let closed: ImageRef | null = null;
let pending: Promise<ImageRef> | null = null;

export function getPreparedClosedChest(): ImageRef | null { return closed; }

export function prepareClosedChest(): Promise<ImageRef> {
  if (closed) return Promise.resolve(closed);
  if (pending) return pending;
  pending = Image.loadAsync(CHEST_CLOSED).then(image => {
    closed = image;
    return image;
  }).catch(error => {
    pending = null;
    throw error;
  });
  return pending;
}
