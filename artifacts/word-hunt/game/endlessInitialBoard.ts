import { getEndlessDictionaryIndex } from "./endlessDictionaryIndex";

export type EndlessInitialBoardOptions = {
  size?: number;
  targetWords?: number;
  maxAttempts?: number;
  maxWordLength?: number;
  random?: () => number;
  excludedWords?: ReadonlySet<string>;
};

export type EndlessInitialBoardResult = {
  grid: string[][];
  availableWordCount: number;
  placedWords: string[];
  attempts: number;
};

type Position = {
  row: number;
  col: number;
};

const DIRECTIONS: Position[] = [
  { row: 0, col: 1 },
  { row: 1, col: 0 },
  { row: 1, col: 1 },
  { row: 1, col: -1 },
];

const LETTER_FREQUENCIES: Array<[string, number]> = [
  ["E", 12.7], ["T", 9.1], ["A", 8.2], ["O", 7.5],
  ["I", 7.0], ["N", 6.7], ["S", 6.3], ["H", 6.1],
  ["R", 6.0], ["D", 4.3], ["L", 4.0], ["C", 2.8],
  ["U", 2.8], ["M", 2.4], ["W", 2.4], ["F", 2.2],
  ["G", 2.0], ["Y", 2.0], ["P", 1.9], ["B", 1.5],
  ["V", 1.0], ["K", 0.8], ["J", 0.15], ["X", 0.15],
  ["Q", 0.10], ["Z", 0.07],
];

function randomIndex(random: () => number, length: number): number {
  return Math.min(length - 1, Math.floor(random() * length));
}

function weightedLetter(random: () => number): string {
  const total = LETTER_FREQUENCIES.reduce(
    (sum, [, weight]) => sum + weight,
    0,
  );

  let value = random() * total;

  for (const [letter, weight] of LETTER_FREQUENCIES) {
    value -= weight;
    if (value <= 0) return letter;
  }

  return "E";
}

function getWordPositions(
  size: number,
  start: Position,
  direction: Position,
  length: number,
): Position[] | null {
  const positions: Position[] = [];

  for (let index = 0; index < length; index += 1) {
    const row = start.row + direction.row * index;
    const col = start.col + direction.col * index;

    if (row < 0 || row >= size || col < 0 || col >= size) {
      return null;
    }

    positions.push({ row, col });
  }

  return positions;
}

function canPlaceWord(
  grid: string[][],
  word: string,
  positions: Position[],
): boolean {
  let intersections = 0;

  for (let index = 0; index < positions.length; index += 1) {
    const { row, col } = positions[index];
    const existing = grid[row][col];

    if (existing !== "" && existing !== word[index]) {
      return false;
    }

    if (existing === word[index]) {
      intersections += 1;
    }
  }

  // Prefer words that connect to existing letters once the board
  // already contains placed words.
  return intersections >= 0;
}

function placeWord(
  grid: string[][],
  word: string,
  positions: Position[],
): void {
  positions.forEach(({ row, col }, index) => {
    grid[row][col] = word[index];
  });
}

function countAvailableWords(
  grid: string[][],
  dictionary: ReadonlySet<string>,
): number {
  const size = grid.length;
  const found = new Set<string>();

  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      for (const direction of DIRECTIONS) {
        let word = "";

        for (let step = 0; step < size; step += 1) {
          const nextRow = row + direction.row * step;
          const nextCol = col + direction.col * step;

          if (
            nextRow < 0 || nextRow >= size ||
            nextCol < 0 || nextCol >= size
          ) {
            break;
          }

          word += grid[nextRow][nextCol];

          if (word.length >= 3 && dictionary.has(word)) {
            found.add(word);
          }

          const reversed = word.split("").reverse().join("");
          if (word.length >= 3 && dictionary.has(reversed)) {
            found.add(reversed);
          }
        }
      }
    }
  }

  return found.size;
}

function createCandidate(
  words: string[],
  dictionary: ReadonlySet<string>,
  options: Required<EndlessInitialBoardOptions>,
): {
  grid: string[][];
  placedWords: string[];
  availableWordCount: number;
} {
  const { size, targetWords, random } = options;
  const grid = Array.from(
    { length: size },
    () => Array.from({ length: size }, () => ""),
  );

  const shuffledWords = [...words].sort(() => random() - 0.5);
  const placedWords: string[] = [];

  for (const word of shuffledWords) {
    if (placedWords.length >= targetWords) break;

    const placements: Array<{
      positions: Position[];
      intersections: number;
    }> = [];

    for (const direction of DIRECTIONS) {
      for (let row = 0; row < size; row += 1) {
        for (let col = 0; col < size; col += 1) {
          const positions = getWordPositions(
            size,
            { row, col },
            direction,
            word.length,
          );

          if (!positions || !canPlaceWord(grid, word, positions)) {
            continue;
          }

          const intersections = positions.reduce(
            (count, position, index) =>
              count +
              (grid[position.row][position.col] === word[index] ? 1 : 0),
            0,
          );

          placements.push({ positions, intersections });
        }
      }
    }

    if (placements.length === 0) continue;

    // Prefer intersections, but retain randomness among similarly
    // connected placements.
    placements.sort((a, b) => b.intersections - a.intersections);

    const bestScore = placements[0].intersections;
    const bestPlacements = placements.filter(
      (placement) => placement.intersections === bestScore,
    );

    const chosen = bestPlacements[randomIndex(random, bestPlacements.length)];
    placeWord(grid, word, chosen.positions);
    placedWords.push(word);
  }

  // Fill every unused cell.
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      if (grid[row][col] === "") {
        grid[row][col] = weightedLetter(random);
      }
    }
  }

  return {
    grid,
    placedWords,
    availableWordCount: countAvailableWords(grid, dictionary),
  };
}

export function generateEndlessInitialBoard(
  dictionary: Iterable<string>,
  suppliedOptions: EndlessInitialBoardOptions = {},
): EndlessInitialBoardResult {
  const options: Required<EndlessInitialBoardOptions> = {
    size: suppliedOptions.size ?? 8,
    targetWords: suppliedOptions.targetWords ?? 8,
    maxAttempts: suppliedOptions.maxAttempts ?? 20,
    maxWordLength: suppliedOptions.maxWordLength ?? 8,
    random: suppliedOptions.random ?? Math.random,
    excludedWords: suppliedOptions.excludedWords ?? new Set<string>(),
  };

  if (!Number.isInteger(options.size) || options.size < 3) {
    throw new Error("Board size must be an integer of at least 3.");
  }

  if (!Number.isInteger(options.targetWords) || options.targetWords < 1) {
    throw new Error("targetWords must be a positive integer.");
  }

  if (!Number.isInteger(options.maxAttempts) || options.maxAttempts < 1) {
    throw new Error("maxAttempts must be a positive integer.");
  }

  if (
    !Number.isInteger(options.maxWordLength) ||
    options.maxWordLength < 3
  ) {
    throw new Error("maxWordLength must be an integer of at least 3.");
  }

  if (typeof options.random !== "function") {
    throw new Error("random must be a function.");
  }

  const dictionaryIndex = getEndlessDictionaryIndex(
    dictionary,
    options.maxWordLength,
  );
  const words = dictionaryIndex.words.filter(word =>
    !options.excludedWords.has(word));

  if (words.length === 0) {
    throw new Error("Dictionary must contain at least one valid word.");
  }

  const dictionarySet = dictionaryIndex.wordsSet;
  let best: {
    grid: string[][];
    placedWords: string[];
    availableWordCount: number;
  } | null = null;

  let attempts = 0;

  for (let attempt = 0; attempt < options.maxAttempts; attempt += 1) {
    attempts += 1;

    const candidate = createCandidate(words, dictionarySet, options);

    if (
      best === null ||
      candidate.availableWordCount > best.availableWordCount ||
      (
        candidate.availableWordCount === best.availableWordCount &&
        candidate.placedWords.length > best.placedWords.length
      )
    ) {
      best = candidate;
    }

    if (
      candidate.availableWordCount >= options.targetWords &&
      candidate.placedWords.length >= options.targetWords
    ) {
      best = candidate;
      break;
    }
  }

  if (!best || best.availableWordCount < 1) {
    throw new Error(
      "Unable to generate an initial board containing a discoverable word.",
    );
  }

  return {
    grid: best.grid.map((row) => [...row]),
    availableWordCount: best.availableWordCount,
    placedWords: [...best.placedWords],
    attempts,
  };
}
