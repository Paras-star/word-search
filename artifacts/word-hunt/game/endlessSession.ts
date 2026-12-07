import { generateEndlessInitialBoard } from './endlessInitialBoard';
import { findEndlessWords, type EndlessCell, type FoundEndlessWord } from './endlessWordFinder';
import type { EndlessReplacementResult } from './endlessReplacementGenerator';

export type EndlessSessionStats = {
  score: number;
  wordsDiscovered: number;
  longestWord: string;
  latestWord: string;
};

export type EndlessSessionResult = {
  stats: EndlessSessionStats;
  durationSeconds: number;
};

export type EndlessSubmission =
  | { status: 'accepted'; word: string; points: number; stats: EndlessSessionStats }
  | { status: 'invalid' | 'duplicate' | 'busy' | 'ended' };

export type EndlessReplacement = (
  grid: string[][],
  cells: EndlessCell[],
  dictionary: ReadonlySet<string>,
  recentWords: ReadonlySet<string>,
) => Promise<EndlessReplacementResult>;

export const EMPTY_ENDLESS_STATS: EndlessSessionStats = {
  score: 0,
  wordsDiscovered: 0,
  longestWord: '',
  latestWord: '',
};

export function scoreEndlessWord(word: string): number {
  if (word.length >= 3 && word.length <= 4) return 5;
  if (word.length <= 6 && word.length >= 5) return 7;
  if (word.length >= 7 && word.length <= 8) return 10;
  return 0;
}

export function recordEndlessWord(
  stats: EndlessSessionStats,
  word: string,
): EndlessSessionStats {
  return {
    score: stats.score + scoreEndlessWord(word),
    wordsDiscovered: stats.wordsDiscovered + 1,
    longestWord: word.length > stats.longestWord.length ? word : stats.longestWord,
    latestWord: word,
  };
}

function cloneGrid(grid: string[][]): string[][] {
  return grid.map((row) => [...row]);
}

function cellKey(cell: EndlessCell): string {
  return `${cell.row},${cell.col}`;
}

function sameCellSequenceOrReverse(
  first: EndlessCell[],
  second: EndlessCell[],
): boolean {
  if (first.length !== second.length) return false;

  const matchesInOrder = first.every(
    (cell, index) =>
      cell.row === second[index].row &&
      cell.col === second[index].col,
  );
  if (matchesInOrder) return true;

  return first.every((cell, index) => {
    const reverseCell = second[second.length - index - 1];
    return cell.row === reverseCell.row && cell.col === reverseCell.col;
  });
}

function validStraightSelection(cells: EndlessCell[], size: number): boolean {
  if (cells.length < 3 || cells.length > 8) return false;
  if (new Set(cells.map(cellKey)).size !== cells.length) return false;
  if (cells.some(({ row, col }) =>
    !Number.isInteger(row) || !Number.isInteger(col)
    || row < 0 || col < 0 || row >= size || col >= size)) return false;

  const first = cells[0];
  const last = cells[cells.length - 1];
  const rowDelta = last.row - first.row;
  const colDelta = last.col - first.col;
  if (!(rowDelta === 0 || colDelta === 0 || Math.abs(rowDelta) === Math.abs(colDelta))) return false;
  if (Math.max(Math.abs(rowDelta), Math.abs(colDelta)) + 1 !== cells.length) return false;

  const rowStep = Math.sign(rowDelta);
  const colStep = Math.sign(colDelta);
  return cells.every((cell, index) =>
    cell.row === first.row + rowStep * index
    && cell.col === first.col + colStep * index);
}

function validateGrid(grid: string[][]): void {
  if (grid.length !== 8 || grid.some((row) => row.length !== 8)) {
    throw new Error('Endless Hunt requires an 8×8 grid.');
  }
  if (grid.some((row) => row.some((letter) => !/^[A-Z]$/.test(letter)))) {
    throw new Error('Endless Hunt grid must contain uppercase A-Z letters.');
  }
}

export function createInitialEndlessSession(
  dictionary: ReadonlySet<string>,
  random: () => number = Math.random,
): { session: EndlessSession; availableWordCount: number; attempts: number } {
  const initial = generateEndlessInitialBoard(dictionary, {
    size: 8,
    targetWords: 8,
    maxAttempts: 100,
    maxWordLength: 8,
    random,
  });
  return {
    session: new EndlessSession(initial.grid),
    availableWordCount: initial.availableWordCount,
    attempts: initial.attempts,
  };
}

export class EndlessSession {
  private grid: string[][];
  private readonly discoveredWords = new Set<string>();
  private currentStats: EndlessSessionStats = { ...EMPTY_ENDLESS_STATS };
  private replacing = false;
  private endedAt: number | null = null;
  readonly startedAt: number;

  constructor(initialGrid: string[][], startedAt = Date.now()) {
    validateGrid(initialGrid);
    this.grid = cloneGrid(initialGrid);
    this.startedAt = startedAt;
  }

  get board(): string[][] {
    return cloneGrid(this.grid);
  }

  get stats(): EndlessSessionStats {
    return { ...this.currentStats };
  }

  get isReplacing(): boolean {
    return this.replacing;
  }

  getRecentWords(limit = 20): ReadonlySet<string> {
    const safeLimit = Number.isInteger(limit) ? Math.max(0, limit) : 20;
    if (safeLimit === 0) return new Set();
    return new Set([...this.discoveredWords].slice(-safeLimit));
  }

  findHint(
    dictionary: ReadonlySet<string>,
    random: () => number = Math.random,
  ): FoundEndlessWord | null {
    if (this.endedAt !== null || this.replacing) return null;
    const candidates = findEndlessWords(this.grid, dictionary, 3)
      .filter((candidate) => !this.discoveredWords.has(candidate.word));
    if (!candidates.length) return null;

    const value = random();
    if (!Number.isFinite(value) || value < 0 || value >= 1) {
      throw new Error('Random function must return a value from 0 inclusive to 1 exclusive.');
    }
    const selected = candidates[Math.floor(value * candidates.length)];
    return { word: selected.word, cells: selected.cells.map((cell) => ({ ...cell })) };
  }

  replaceBoard(grid: string[][]): boolean {
    if (this.endedAt !== null || this.replacing) return false;
    validateGrid(grid);
    this.grid = cloneGrid(grid);
    return true;
  }

  async submitSelection(
    selectedCells: EndlessCell[],
    dictionary: ReadonlySet<string>,
    replace: EndlessReplacement,
  ): Promise<EndlessSubmission> {
    if (this.endedAt !== null) return { status: 'ended' };
    if (this.replacing) return { status: 'busy' };
    if (!validStraightSelection(selectedCells, this.grid.length)) return { status: 'invalid' };

    const selectedWord = selectedCells
      .map(({ row, col }) => this.grid[row]?.[col] ?? '')
      .join('');
    const reversedWord = selectedWord.split('').reverse().join('');
    const word = dictionary.has(selectedWord)
      ? selectedWord
      : dictionary.has(reversedWord) ? reversedWord : null;
    if (!word) return { status: 'invalid' };
    if (this.discoveredWords.has(word)) return { status: 'duplicate' };

    const placement = findEndlessWords(this.grid, dictionary, 3)
      .find((candidate) =>
        candidate.word === word &&
        sameCellSequenceOrReverse(candidate.cells, selectedCells),
      );
    if (!placement) return { status: 'invalid' };

    const originalGrid = cloneGrid(this.grid);
    this.replacing = true;
    try {
      const recentWords = [...this.discoveredWords, word].slice(-20);
      const result = await replace(
        cloneGrid(originalGrid),
        placement.cells,
        dictionary,
        new Set(recentWords),
      );
      validateGrid(result.grid);
      if (!result.hasAvailableWords) {
        throw new Error('Replacement produced a board with no available words.');
      }

      const cleared = new Set(placement.cells.map(cellKey));
      for (let row = 0; row < 8; row += 1) {
        for (let col = 0; col < 8; col += 1) {
          if (!cleared.has(`${row},${col}`) && result.grid[row][col] !== originalGrid[row][col]) {
            throw new Error('Replacement changed a surviving letter.');
          }
        }
      }

      this.grid = cloneGrid(result.grid);
      this.discoveredWords.add(word);
      this.currentStats = recordEndlessWord(this.currentStats, word);
      return {
        status: 'accepted',
        word,
        points: scoreEndlessWord(word),
        stats: this.stats,
      };
    } finally {
      this.replacing = false;
    }
  }

  end(endedAt = Date.now()): EndlessSessionResult {
    if (this.replacing) throw new Error('Wait for the grid replacement to finish before ending.');
    if (this.endedAt === null) this.endedAt = Math.max(this.startedAt, endedAt);
    return {
      stats: this.stats,
      durationSeconds: Math.floor((this.endedAt - this.startedAt) / 1000),
    };
  }
}
