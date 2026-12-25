import AsyncStorage from '@react-native-async-storage/async-storage';
import { DUMPLINGS, DUMPLING_BY_ID, type Dumpling, type DumplingRarity } from '@/data/dumplings';
import type { PuzzleCompletion } from '@/services/rewardGateway';
import { DUMPLING_STORAGE_KEY, readSavedGameItem } from './storage';
import { withGameStateLock } from './gameStateLock';

const STORAGE_KEY = DUMPLING_STORAGE_KEY;

export type RewardCollectionState = 'earned' | 'collected';

export type DumplingReward = {
  id: string;
  dumplingId: string;
  rarity: DumplingRarity;
  earnedAt: string;
  collectionState: RewardCollectionState;
  puzzleId: string;
  // Preserve the result of a paid purchase across lost-response retries.
  treasureDuplicate?: boolean;
};

export type RewardStore = {
  rewards: DumplingReward[];
  ownedDumplingIds: string[];
  pendingRewardId: string | null;
};

const EMPTY_STORE: RewardStore = { rewards: [], ownedDumplingIds: [], pendingRewardId: null };
const RARITY_WEIGHTS: Record<DumplingRarity, number> = {
  Common: 50,
  Uncommon: 27,
  Rare: 14,
  Epic: 7,
  Legendary: 2,
};

function isRarity(value: unknown): value is DumplingRarity {
  return value === 'Common' || value === 'Uncommon' || value === 'Rare' || value === 'Epic' || value === 'Legendary';
}

function parseStore(value: string | null): RewardStore {
  if (value === null) return EMPTY_STORE;
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object') throw new Error('Invalid reward store');
    const candidate = parsed as Partial<RewardStore>;
    if (!Array.isArray(candidate.rewards) || !Array.isArray(candidate.ownedDumplingIds)) {
      throw new Error('Invalid reward collection');
    }
    const rewards = Array.isArray(candidate.rewards)
      ? candidate.rewards.filter((reward): reward is DumplingReward => Boolean(
          reward
          && typeof reward.id === 'string'
          && typeof reward.dumplingId === 'string'
          && DUMPLING_BY_ID[reward.dumplingId]
          && isRarity(reward.rarity)
          && typeof reward.earnedAt === 'string'
          && (reward.collectionState === 'earned' || reward.collectionState === 'collected')
          && typeof reward.puzzleId === 'string',
        ))
      : [];
    const ownedDumplingIds = Array.isArray(candidate.ownedDumplingIds)
      ? candidate.ownedDumplingIds.filter((id): id is string => typeof id === 'string' && Boolean(DUMPLING_BY_ID[id]))
      : [];
    const pendingRewardId = typeof candidate.pendingRewardId === 'string' && rewards.some((reward) => reward.id === candidate.pendingRewardId)
      ? candidate.pendingRewardId
      : null;
    return { rewards, ownedDumplingIds: [...new Set(ownedDumplingIds)], pendingRewardId };
  } catch {
    throw new Error('Saved reward collection could not be read');
  }
}

export async function loadRewardStore(): Promise<RewardStore> {
  return parseStore(await readSavedGameItem(STORAGE_KEY));
}

async function saveStore(store: RewardStore): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(store));
}

export function chooseDumpling(randomValue = Math.random(), ownedDumplingIds: readonly string[] = [], itemRandomValue = Math.random()): Dumpling {
  const clamped = Math.min(Math.max(randomValue, 0), 0.999999);
  const totalWeight = Object.values(RARITY_WEIGHTS).reduce((sum, weight) => sum + weight, 0);
  let cursor = clamped * totalWeight;
  let chosenRarity: DumplingRarity = 'Common';
  for (const rarity of Object.keys(RARITY_WEIGHTS) as DumplingRarity[]) {
    cursor -= RARITY_WEIGHTS[rarity];
    if (cursor < 0) {
      chosenRarity = rarity;
      break;
    }
  }
  const candidates = DUMPLINGS.filter((dumpling) => dumpling.rarity === chosenRarity);
  const owned = new Set(ownedDumplingIds);
  const uncollected = candidates.filter((dumpling) => !owned.has(dumpling.id));
  const pool = uncollected.length ? uncollected : candidates;
  const index = Math.floor(Math.min(Math.max(itemRandomValue, 0), 0.999999) * pool.length);
  return pool[index];
}

function createRewardId(puzzleId: string): string {
  return `${puzzleId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function generateAndPersistReward(completion: PuzzleCompletion): Promise<DumplingReward> {
  return withGameStateLock(async () => {
    const store = await loadRewardStore();
    const existingForPuzzle = store.rewards.find((reward) => reward.puzzleId === completion.puzzleId);
    if (existingForPuzzle) return existingForPuzzle;
    const existingPending = store.pendingRewardId
      ? store.rewards.find((reward) => reward.id === store.pendingRewardId && reward.collectionState === 'earned')
      : undefined;
    if (existingPending) return existingPending;

    const dumpling = chooseDumpling(Math.random(), store.ownedDumplingIds);
    const reward: DumplingReward = {
      id: createRewardId(completion.puzzleId),
      dumplingId: dumpling.id,
      rarity: dumpling.rarity,
      earnedAt: new Date().toISOString(),
      collectionState: 'earned',
      puzzleId: completion.puzzleId,
    };
    await saveStore({
      ...store,
      rewards: [...store.rewards, reward],
      pendingRewardId: reward.id,
    });
    return reward;
  });
}

export async function getPendingReward(): Promise<DumplingReward | null> {
  const store = await loadRewardStore();
  if (!store.pendingRewardId) return null;
  return store.rewards.find((reward) => reward.id === store.pendingRewardId) ?? null;
}

export async function collectReward(rewardId: string): Promise<{ reward: DumplingReward; isDuplicate: boolean }> {
  return withGameStateLock(async () => {
    const store = await loadRewardStore();
    const reward = store.rewards.find((item) => item.id === rewardId);
    if (!reward) throw new Error('Reward not found');
    const isDuplicate = store.ownedDumplingIds.includes(reward.dumplingId);
    const collectedReward: DumplingReward = { ...reward, collectionState: 'collected' };
    await saveStore({
      rewards: store.rewards.map((item) => item.id === rewardId ? collectedReward : item),
      ownedDumplingIds: isDuplicate ? store.ownedDumplingIds : [...store.ownedDumplingIds, reward.dumplingId],
      pendingRewardId: store.pendingRewardId === rewardId ? null : store.pendingRewardId,
    });
    return { reward: collectedReward, isDuplicate };
  });
}

export async function getCollection(): Promise<{ ownedDumplingIds: string[]; rewards: DumplingReward[] }> {
  const store = await loadRewardStore();
  return { ownedDumplingIds: store.ownedDumplingIds, rewards: store.rewards };
}