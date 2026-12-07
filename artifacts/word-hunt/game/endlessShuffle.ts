import { generateEndlessInitialBoard } from './endlessInitialBoard';
import { findEndlessWords } from './endlessWordFinder';

export type EndlessShuffleOptions = {
  random?: () => number;
  recentWords?: ReadonlySet<string>;
  currentGrid?: string[][];
  maxCandidates?: number;
};

export type EndlessShuffleResult = {
  grid: string[][];
  availableWordCount: number;
  freshWordCount: number;
  recentWordCount: number;
  directionCount: number;
  lineCount: number;
  maxLineShare: number;
  attempts: number;
};

const BOARD_SIZE = 8;
const TARGET_WORD_COUNT = 8;
const DEFAULT_MAX_CANDIDATES = 32;

type Quality = Omit<EndlessShuffleResult, 'grid' | 'attempts'>;

function normalizeWords(dictionary: ReadonlySet<string>): Set<string> {
  return new Set(
    [...dictionary]
      .filter((word): word is string => typeof word === 'string')
      .map((word) => word.trim().toUpperCase())
      .filter((word) => word.length >= 3 && word.length <= 8 && /^[A-Z]+$/.test(word)),
  );
}

function sameGrid(first: string[][] | undefined, second: string[][]): boolean {
  return !!first
    && first.length === second.length
    && first.every((row, rowIndex) =>
      row.length === second[rowIndex]?.length
      && row.every((letter, colIndex) => letter === second[rowIndex][colIndex]));
}

function evaluateBoard(
  grid: string[][],
  dictionary: ReadonlySet<string>,
  recentWords: ReadonlySet<string>,
): Quality {
  const found = findEndlessWords(grid, dictionary, 3);
  const available = new Set(found.map(({ word }) => word));
  const fresh = new Set([...available].filter((word) => !recentWords.has(word)));
  const recent = new Set([...available].filter((word) => recentWords.has(word)));
  const directions = new Set<string>();
  const wordsByLine = new Map<string, Set<string>>();

  for (const candidate of found) {
    if (recentWords.has(candidate.word)) continue;
    const first = candidate.cells[0];
    const last = candidate.cells[candidate.cells.length - 1];
    const rowDelta = last.row - first.row;
    const colDelta = last.col - first.col;
    let orientation: string;
    let line: string;
    if (rowDelta === 0) {
      orientation = 'horizontal';
      line = `${orientation}:${first.row}`;
    } else if (colDelta === 0) {
      orientation = 'vertical';
      line = `${orientation}:${first.col}`;
    } else if (rowDelta * colDelta > 0) {
      orientation = 'diagonal-down-right';
      line = `${orientation}:${first.row - first.col}`;
    } else {
      orientation = 'diagonal-down-left';
      line = `${orientation}:${first.row + first.col}`;
    }
    directions.add(orientation);
    if (!wordsByLine.has(line)) wordsByLine.set(line, new Set());
    wordsByLine.get(line)!.add(candidate.word);
  }

  const largestLine = Math.max(0, ...[...wordsByLine.values()].map((words) => words.size));
  return {
    availableWordCount: available.size,
    freshWordCount: fresh.size,
    recentWordCount: recent.size,
    directionCount: directions.size,
    lineCount: wordsByLine.size,
    maxLineShare: fresh.size ? largestLine / fresh.size : 0,
  };
}

function isBetter(candidate: Quality, current: Quality | null): boolean {
  if (!current) return true;
  if (candidate.recentWordCount !== current.recentWordCount) {
    return candidate.recentWordCount < current.recentWordCount;
  }
  if (candidate.availableWordCount !== current.availableWordCount) {
    return candidate.availableWordCount > current.availableWordCount;
  }
  if (candidate.freshWordCount !== current.freshWordCount) {
    return candidate.freshWordCount > current.freshWordCount;
  }
  if (candidate.directionCount !== current.directionCount) {
    return candidate.directionCount > current.directionCount;
  }
  if (candidate.lineCount !== current.lineCount) return candidate.lineCount > current.lineCount;
  return candidate.maxLineShare < current.maxLineShare;
}

export function generateEndlessShuffleBoard(
  dictionary: ReadonlySet<string>,
  options: EndlessShuffleOptions = {},
): EndlessShuffleResult {
  const words = normalizeWords(dictionary);
  if (words.size < TARGET_WORD_COUNT) {
    throw new Error('Endless Hunt needs at least eight valid words to shuffle.');
  }

  const recentWords = new Set(
    [...(options.recentWords ?? new Set<string>())].map((word) => word.trim().toUpperCase()),
  );
  const freshWords = new Set([...words].filter((word) => !recentWords.has(word)));
  const generationWords = freshWords.size >= TARGET_WORD_COUNT ? freshWords : words;
  const minimumFreshWords = Math.min(TARGET_WORD_COUNT, freshWords.size);
  const maxCandidates = Number.isInteger(options.maxCandidates)
    ? Math.max(1, options.maxCandidates!)
    : DEFAULT_MAX_CANDIDATES;
  const random = options.random ?? Math.random;
  let best: { grid: string[][]; quality: Quality; attempts: number } | null = null;

  for (let attempt = 1; attempt <= maxCandidates; attempt += 1) {
    const candidate = generateEndlessInitialBoard(generationWords, {
      size: BOARD_SIZE,
      targetWords: TARGET_WORD_COUNT,
      maxAttempts: 1,
      maxWordLength: BOARD_SIZE,
      random,
    });
    if (sameGrid(options.currentGrid, candidate.grid)) continue;

    const quality = evaluateBoard(candidate.grid, words, recentWords);
    const acceptable = quality.availableWordCount >= TARGET_WORD_COUNT
      && quality.freshWordCount >= minimumFreshWords
      && quality.directionCount === 4
      && quality.lineCount >= 6
      && quality.maxLineShare <= 0.5;
    if (!acceptable) continue;

    if (isBetter(quality, best?.quality ?? null)) {
      best = { grid: candidate.grid, quality, attempts: attempt };
    }

    // A varied board with no recent words is already a strong result; return
    // quickly rather than making shuffle generation hold the UI thread longer.
    if (
      quality.recentWordCount === 0
      && quality.availableWordCount >= TARGET_WORD_COUNT
      && quality.lineCount >= 8
      && quality.maxLineShare <= 0.35
    ) {
      return {
        grid: candidate.grid.map((row) => [...row]),
        ...quality,
        attempts: attempt,
      };
    }
  }

  if (!best) {
    throw new Error('Could not create a varied Endless Hunt board. Try shuffling again.');
  }
  return {
    grid: best.grid.map((row) => [...row]),
    ...best.quality,
    attempts: best.attempts,
  };
}
