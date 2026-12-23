import { dailySeed, parseLocalDateKey } from './daily';
import { ONBOARDING_STEPS } from './onboarding';
import { CATEGORIES } from '@/data/categories';
import type { Cell, GameMode, Puzzle } from './types';

export const PUZZLE_SESSION_VERSION = 1 as const;
export const MAX_ACTIVE_ELAPSED_SECONDS = 604_800;

export type PuzzleSessionRoute = {
  key: string;
  categoryId: string;
  mode: GameMode;
  seed: string;
  onboardingStep?: number;
  dailyDate?: string;
};

export type PuzzleSessionCompletion = {
  stage: number;
  finalScore: number;
  finalTime: number;
};

export type PuzzleSession = {
  version: typeof PUZZLE_SESSION_VERSION;
  status: 'active' | 'completing';
  route: PuzzleSessionRoute;
  puzzle: Puzzle;
  difficulty: number;
  score: number;
  elapsedSeconds: number;
  timeLeftSeconds: number;
  hints: number;
  foundWords: string[];
  bonusWords: string[];
  foundPaths: Record<string, Cell[]>;
  startedAtMs: number;
  analyticsStartedAtMs: number;
  updatedAtMs: number;
  completion?: PuzzleSessionCompletion;
};

export type PuzzleSessionLoadResult =
  | { status: 'none' }
  | { status: 'available'; session: PuzzleSession }
  | { status: 'invalid'; reason: string }
  | { status: 'error' };

type RouteIdentityInput = {
  categoryId?: string;
  mode?: string;
  seed?: string;
  onboardingStep?: string | number;
  dailyDate?: string;
};

export type ParsedGameRoute =
  | { status: 'valid'; route: PuzzleSessionRoute }
  | { status: 'invalid'; redirectTo: '/' | '/categories' | '/daily' };

type GameRouteInput = {
  categoryId?: unknown;
  mode?: unknown;
  seed?: unknown;
  onboardingStep?: unknown;
  dailyDate?: unknown;
};

export function getPuzzleSessionKey(route: RouteIdentityInput): string {
  if (route.onboardingStep !== undefined) return `onboarding:${route.onboardingStep}`;
  if (route.dailyDate !== undefined) return `daily:${route.dailyDate}`;
  const categoryId = route.categoryId ?? '';
  const mode = route.mode === 'time' ? 'time' : 'classic';
  return `category:${categoryId}:${mode}:${route.seed ?? `${categoryId}:default`}`;
}

export function parseGameRoute(input: GameRouteInput): ParsedGameRoute {
  const hasOnboarding = input.onboardingStep !== undefined;
  const hasDaily = input.dailyDate !== undefined;
  if (hasOnboarding && hasDaily) return { status: 'invalid', redirectTo: '/categories' };

  if (hasOnboarding) {
    const step = typeof input.onboardingStep === 'number'
      ? input.onboardingStep
      : typeof input.onboardingStep === 'string' && /^(0|[1-5])$/.test(input.onboardingStep)
        ? Number(input.onboardingStep)
        : -1;
    const definition = ONBOARDING_STEPS[step];
    const categoryId = `onboarding-${step}`;
    if (!definition
      || (input.categoryId !== undefined && input.categoryId !== categoryId)
      || (input.mode !== undefined && input.mode !== 'classic')
      || (input.seed !== undefined && input.seed !== definition.seed)) {
      return { status: 'invalid', redirectTo: '/' };
    }
    return {
      status: 'valid',
      route: {
        key: getPuzzleSessionKey({ onboardingStep: step }),
        categoryId,
        mode: 'classic',
        seed: definition.seed,
        onboardingStep: step,
      },
    };
  }

  if (hasDaily) {
    if (typeof input.dailyDate !== 'string' || !parseLocalDateKey(input.dailyDate)) {
      return { status: 'invalid', redirectTo: '/daily' };
    }
    const categoryId = `daily-${input.dailyDate}`;
    const seed = dailySeed(input.dailyDate);
    if ((input.categoryId !== undefined && input.categoryId !== categoryId)
      || (input.mode !== undefined && input.mode !== 'classic')
      || (input.seed !== undefined && input.seed !== seed)) {
      return { status: 'invalid', redirectTo: '/daily' };
    }
    return {
      status: 'valid',
      route: {
        key: getPuzzleSessionKey({ dailyDate: input.dailyDate }),
        categoryId,
        mode: 'classic',
        seed,
        dailyDate: input.dailyDate,
      },
    };
  }

  if (typeof input.categoryId !== 'string'
    || !CATEGORIES.some((category) => category.id === input.categoryId)) {
    return { status: 'invalid', redirectTo: '/categories' };
  }
  if (input.mode !== undefined && input.mode !== 'classic' && input.mode !== 'time') {
    return { status: 'invalid', redirectTo: '/categories' };
  }
  const mode: GameMode = input.mode === 'time' ? 'time' : 'classic';
  const seed = input.seed === undefined ? `${input.categoryId}:default` : input.seed;
  if (typeof seed !== 'string' || seed.length === 0 || seed.length > 256) {
    return { status: 'invalid', redirectTo: '/categories' };
  }
  return {
    status: 'valid',
    route: {
      key: getPuzzleSessionKey({ categoryId: input.categoryId, mode, seed }),
      categoryId: input.categoryId,
      mode,
      seed,
    },
  };
}

export function canStartNewPuzzle(
  routeIsValid: boolean,
  loadedKey: string | null,
  requestedKey: string,
  loadStatus: PuzzleSessionLoadResult['status'] | null,
): boolean {
  return routeIsValid && loadedKey === requestedKey && loadStatus === 'none';
}

export function advanceActiveElapsedSeconds(elapsedSeconds: number, appIsActive: boolean): number {
  if (!appIsActive) return Math.max(0, Math.min(MAX_ACTIVE_ELAPSED_SECONDS, Math.floor(elapsedSeconds)));
  return Math.min(MAX_ACTIVE_ELAPSED_SECONDS, Math.max(0, Math.floor(elapsedSeconds)) + 1);
}

export function getPuzzleCompletionTime(mode: GameMode, elapsedSeconds: number, timeLeftSeconds: number): number {
  if (mode === 'time') return Math.max(0, Math.min(120, 120 - Math.floor(timeLeftSeconds)));
  return Math.max(0, Math.min(MAX_ACTIVE_ELAPSED_SECONDS, Math.floor(elapsedSeconds)));
}

export function createPuzzleSessionSnapshotController(initial: PuzzleSession) {
  let latest = initial;
  return {
    snapshot: () => latest,
    update: (patch: Partial<PuzzleSession>, updatedAtMs = Date.now()) => {
      latest = { ...latest, ...patch, updatedAtMs };
      return latest;
    },
    persist: (save: (session: PuzzleSession) => Promise<void>) => save(latest),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIntegerBetween(value: unknown, minimum: number, maximum: number): value is number {
  return Number.isSafeInteger(value) && (value as number) >= minimum && (value as number) <= maximum;
}

function isCell(value: unknown, size: number): value is Cell {
  return isRecord(value)
    && isIntegerBetween(value.row, 0, size - 1)
    && isIntegerBetween(value.col, 0, size - 1);
}

function isPathForWord(value: unknown, word: string, grid: string[][], size: number): value is Cell[] {
  if (!Array.isArray(value) || value.length !== word.length || !value.every((cell) => isCell(cell, size))) return false;
  const cells = value as Cell[];
  const uniqueCells = new Set(cells.map((cell) => `${cell.row}:${cell.col}`));
  if (uniqueCells.size !== word.length) return false;
  const rowStep = Math.sign(cells[1].row - cells[0].row);
  const colStep = Math.sign(cells[1].col - cells[0].col);
  if (rowStep === 0 && colStep === 0) return false;
  if (rowStep !== 0 && colStep !== 0
    && Math.abs(cells[1].row - cells[0].row) !== Math.abs(cells[1].col - cells[0].col)) return false;
  for (let index = 1; index < cells.length; index += 1) {
    if (cells[index].row !== cells[0].row + rowStep * index
      || cells[index].col !== cells[0].col + colStep * index) return false;
  }
  const letters = value.map((cell) => grid[cell.row][cell.col]).join('');
  return letters === word;
}

function isPuzzle(value: unknown): value is Puzzle {
  if (!isRecord(value)
    || typeof value.id !== 'string' || value.id.length === 0
    || typeof value.categoryId !== 'string' || value.categoryId.length === 0
    || !isIntegerBetween(value.size, 3, 20)
    || !Array.isArray(value.grid) || value.grid.length !== value.size
    || !value.grid.every((row) => Array.isArray(row) && row.length === value.size
      && row.every((letter) => typeof letter === 'string' && /^[A-Z]$/.test(letter)))
    || !Array.isArray(value.words) || value.words.length === 0
    || !value.words.every((word) => typeof word === 'string' && /^[A-Z]{2,20}$/.test(word))
    || new Set(value.words).size !== value.words.length
    || !isRecord(value.placements)) return false;

  const grid = value.grid as string[][];
  const words = value.words as string[];
  const placements = value.placements as Record<string, unknown>;
  if (Object.keys(placements).length !== words.length) return false;
  return words.every((word) => {
    const placement = placements[word];
    if (!isRecord(placement) || placement.word !== word
      || !isCell(placement.start, value.size as number)
      || !isCell(placement.end, value.size as number)
      || !isPathForWord(placement.cells, word, grid, value.size as number)) return false;
    const cells = placement.cells as Cell[];
    return cells.length > 0
      && cells[0].row === (placement.start as Cell).row
      && cells[0].col === (placement.start as Cell).col
      && cells[cells.length - 1].row === (placement.end as Cell).row
      && cells[cells.length - 1].col === (placement.end as Cell).col;
  });
}

export function validatePuzzleSession(value: unknown): value is PuzzleSession {
  if (!isRecord(value) || value.version !== PUZZLE_SESSION_VERSION
    || (value.status !== 'active' && value.status !== 'completing')
    || !isRecord(value.route)) return false;

  const puzzle = value.puzzle;
  if (!isPuzzle(puzzle)) return false;
  const route = value.route;
  if (typeof route.key !== 'string' || !route.key
    || typeof route.categoryId !== 'string' || !route.categoryId
    || (route.mode !== 'classic' && route.mode !== 'time')
    || typeof route.seed !== 'string' || route.seed.length === 0 || route.seed.length > 256
    || route.key !== getPuzzleSessionKey({
      categoryId: route.categoryId,
      mode: route.mode,
      seed: route.seed,
      onboardingStep: route.onboardingStep as number | undefined,
      dailyDate: route.dailyDate as string | undefined,
    })
    || puzzle.categoryId !== route.categoryId
    || value.difficulty !== puzzle.size
    || !isIntegerBetween(value.score, 0, 100_000_000)
    || !isIntegerBetween(value.elapsedSeconds, 0, MAX_ACTIVE_ELAPSED_SECONDS)
    || !isIntegerBetween(value.timeLeftSeconds, 0, 120)
    || !isIntegerBetween(value.hints, 0, 10_000)
    || !Number.isFinite(value.startedAtMs) || (value.startedAtMs as number) <= 0
    || !Number.isFinite(value.analyticsStartedAtMs) || (value.analyticsStartedAtMs as number) <= 0
    || !Number.isFinite(value.updatedAtMs) || (value.updatedAtMs as number) <= 0
    || !Array.isArray(value.foundWords)
    || !value.foundWords.every((word) => typeof word === 'string' && puzzle.words.includes(word))
    || new Set(value.foundWords).size !== value.foundWords.length
    || !Array.isArray(value.bonusWords)
    || !value.bonusWords.every((word) => typeof word === 'string' && /^[A-Z]{3,20}$/.test(word))
    || new Set(value.bonusWords).size !== value.bonusWords.length
    || !isRecord(value.foundPaths)) return false;

  if (route.onboardingStep !== undefined
    && (!isIntegerBetween(route.onboardingStep, 0, 5)
      || route.categoryId !== `onboarding-${route.onboardingStep}`
      || route.mode !== 'classic'
      || route.seed !== ONBOARDING_STEPS[route.onboardingStep].seed)) return false;
  if (route.dailyDate !== undefined
    && (typeof route.dailyDate !== 'string'
      || !parseLocalDateKey(route.dailyDate)
      || route.categoryId !== `daily-${route.dailyDate}`
      || route.mode !== 'classic'
      || route.seed !== dailySeed(route.dailyDate))) return false;
  if (route.onboardingStep !== undefined && route.dailyDate !== undefined) return false;
  if (route.onboardingStep === undefined && route.dailyDate === undefined
    && !CATEGORIES.some((category) => category.id === route.categoryId)) return false;
  const foundWords = value.foundWords as string[];
  const foundPaths = value.foundPaths as Record<string, unknown>;
  if (Object.keys(foundPaths).length !== foundWords.length
    || !foundWords.every((word) => isPathForWord(foundPaths[word], word, puzzle.grid, puzzle.size))) return false;
  if (puzzle.id !== `${route.categoryId}-${route.seed}`) return false;

  if (value.status === 'active') {
    return value.completion === undefined && foundWords.length < puzzle.words.length;
  }
  const completion = value.completion;
  return foundWords.length === puzzle.words.length
    && isRecord(completion)
    && isIntegerBetween(completion.stage, 0, 3)
    && isIntegerBetween(completion.finalScore, 0, 100_000_000)
    && isIntegerBetween(completion.finalTime, 0, MAX_ACTIVE_ELAPSED_SECONDS);
}

export function parsePuzzleSession(value: unknown): PuzzleSessionLoadResult {
  if (!isRecord(value) || value.version !== PUZZLE_SESSION_VERSION) {
    return { status: 'invalid', reason: 'The saved puzzle uses an unsupported format.' };
  }
  if (!validatePuzzleSession(value)) {
    return { status: 'invalid', reason: 'The saved puzzle is incomplete or damaged.' };
  }
  return { status: 'available', session: value };
}
