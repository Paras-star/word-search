import { DAILY_WORDS } from '@/data/dailyWords';

// Prototype source shared with the Endless quality simulation.
// Keep this adapter separate so a curated production list can replace it later.
export const ENDLESS_DICTIONARY: ReadonlySet<string> = new Set(
  DAILY_WORDS
    .map((word) => word.trim().toUpperCase())
    .filter((word) => /^[A-Z]{3,8}$/.test(word)),
);
