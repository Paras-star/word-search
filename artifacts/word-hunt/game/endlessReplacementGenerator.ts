export type EndlessReplacementCell = {
  row: number;
  col: number;
};

export type EndlessReplacementResult = {
  grid: string[][];
  generatedWord: string | null;
  generatedCells: EndlessReplacementCell[];
  strategy: "connected" | "partial" | "fresh" | "random";
  availableWordCount: number;
  hasAvailableWords: boolean;
  attempts: number;
};

type Candidate = {
  word: string;
  letters: string;
  cells: EndlessReplacementCell[];
  survivingLetters: number;
};

type GeneratorOptions = {
  random?: () => number;
  maxAttempts?: number;
  minimumAvailableWords?: number;
  maxWordLength?: number;
  recentWords?: ReadonlySet<string>;
};

type BoardEvaluation = {
  availableWords: Set<string>;
  freshWordCount: number;
  recentWordCount: number;
};

const DIRECTIONS: EndlessReplacementCell[] = [
  { row: 0, col: 1 },
  { row: 1, col: 0 },
  { row: 1, col: 1 },
  { row: 1, col: -1 },
];

const LETTER_FREQUENCY =
  "EEEEEEEEAAAAAAAARRRRRRIIIIIIIIOOOOOOOOTTTTTTNNNNNNSSSSSSLLLLUUUUDDDDGGGCCCBMMPPFFHHVVWWYYKJXQZ";

function randomIndex(random: () => number, length: number): number {
  if (length <= 0) {
    throw new Error("Cannot select from an empty collection.");
  }

  const value = random();

  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new Error(
      "Random function must return a value from 0 inclusive to 1 exclusive.",
    );
  }

  return Math.floor(value * length);
}

function cloneGrid(grid: string[][]): string[][] {
  return grid.map((row) => [...row]);
}

function validateGrid(grid: string[][]): void {
  if (!grid.length || !grid[0]?.length) {
    throw new Error("Endless Hunt grid cannot be empty.");
  }

  const cols = grid[0].length;

  if (grid.some((row) => row.length !== cols)) {
    throw new Error("Endless Hunt grid must be rectangular.");
  }

  if (grid.some((row => row.some((letter) => !/^[A-Z]$/.test(letter))))) {
    throw new Error("Endless Hunt grid must contain uppercase A-Z letters.");
  }
}

function normaliseDictionary(
  dictionary: ReadonlySet<string>,
  maxWordLength: number,
): string[] {
  return [
    ...new Set(
      [...dictionary]
        .map((word) => word.trim().toUpperCase())
        .filter(
          (word) =>
            word.length >= 3 &&
            word.length <= maxWordLength &&
            /^[A-Z]+$/.test(word),
        ),
    ),
  ];
}

function findAvailableWords(
  grid: string[][],
  dictionary: ReadonlySet<string>,
): Set<string> {
  const rows = grid.length;
  const cols = grid[0].length;
  const found = new Set<string>();

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      for (const direction of DIRECTIONS) {
        let letters = "";
        let currentRow = row;
        let currentCol = col;

        while (
          currentRow >= 0 &&
          currentRow < rows &&
          currentCol >= 0 &&
          currentCol < cols
        ) {
          letters += grid[currentRow][currentCol];

          if (dictionary.has(letters)) {
            found.add(letters);
          }

          const reversed = letters.split("").reverse().join("");

          if (dictionary.has(reversed)) {
            found.add(reversed);
          }

          currentRow += direction.row;
          currentCol += direction.col;
        }
      }
    }
  }

  return found;
}

function evaluateBoard(
  grid: string[][],
  dictionary: ReadonlySet<string>,
  recentWords: ReadonlySet<string>,
): BoardEvaluation {
  const availableWords = findAvailableWords(grid, dictionary);

  let freshWordCount = 0;
  let recentWordCount = 0;

  for (const word of availableWords) {
    if (recentWords.has(word)) {
      recentWordCount++;
    } else {
      freshWordCount++;
    }
  }

  return {
    availableWords,
    freshWordCount,
    recentWordCount,
  };
}

function findCandidates(
  grid: string[][],
  cleared: ReadonlySet<string>,
  words: string[],
): Candidate[] {
  const rows = grid.length;
  const cols = grid[0].length;
  const candidates: Candidate[] = [];
  const seen = new Set<string>();

  for (const word of words) {
    const reversed = word.split("").reverse().join("");
    const orientations = word === reversed ? [word] : [word, reversed];

    for (const letters of orientations) {
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
          for (const direction of DIRECTIONS) {
            const cells: EndlessReplacementCell[] = [];
            let survivingLetters = 0;
            let clearedLetters = 0;
            let valid = true;

            for (let i = 0; i < letters.length; i++) {
              const cellRow = row + direction.row * i;
              const cellCol = col + direction.col * i;

              if (
                cellRow < 0 ||
                cellRow >= rows ||
                cellCol < 0 ||
                cellCol >= cols
              ) {
                valid = false;
                break;
              }

              const key = `${cellRow},${cellCol}`;
              const isCleared = cleared.has(key);

              if (isCleared) {
                clearedLetters++;
              } else {
                if (grid[cellRow][cellCol] !== letters[i]) {
                  valid = false;
                  break;
                }

                survivingLetters++;
              }

              cells.push({ row: cellRow, col: cellCol });
            }

            if (!valid || clearedLetters === 0) continue;

            const key =
              `${word}:` +
              cells.map((cell) => `${cell.row},${cell.col}`).join(";");

            if (seen.has(key)) continue;
            seen.add(key);

            candidates.push({
              word,
              letters,
              cells,
              survivingLetters,
            });
          }
        }
      }
    }
  }

  return candidates;
}

function fillClearedCells(
  grid: string[][],
  cleared: ReadonlySet<string>,
  random: () => number,
): void {
  for (const key of cleared) {
    const [row, col] = key.split(",").map(Number);

    if (grid[row][col] === "") {
      grid[row][col] =
        LETTER_FREQUENCY[randomIndex(random, LETTER_FREQUENCY.length)];
    }
  }
}

function createBoard(
  originalGrid: string[][],
  cleared: ReadonlySet<string>,
  candidate: Candidate | null,
  random: () => number,
): string[][] {
  const grid = cloneGrid(originalGrid);

  for (const key of cleared) {
    const [row, col] = key.split(",").map(Number);
    grid[row][col] = "";
  }

  if (candidate) {
    candidate.cells.forEach((cell, index) => {
      const key = `${cell.row},${cell.col}`;

      if (cleared.has(key)) {
        grid[cell.row][cell.col] = candidate.letters[index];
      }
    });
  }

  fillClearedCells(grid, cleared, random);

  return grid;
}

function candidateStrategy(
  candidate: Candidate | null,
): EndlessReplacementResult["strategy"] {
  if (!candidate) return "random";
  if (candidate.survivingLetters >= 2) return "connected";
  if (candidate.survivingLetters === 1) return "partial";
  return "fresh";
}

function scoreBoard(
  evaluation: BoardEvaluation,
  candidate: Candidate | null,
  recentWords: ReadonlySet<string>,
): number {
  const candidateIsRecent =
    candidate !== null && recentWords.has(candidate.word);

  // Newly available words carry much more value than recently discovered
  // words. This encourages variety across consecutive replacements.
  const freshWordScore = evaluation.freshWordCount * 100;

  // Keep enough total words available to avoid making the board feel empty.
  const totalWordScore = evaluation.availableWords.size * 15;

  // Penalise boards that are dominated by recently discovered words.
  const repetitionPenalty = evaluation.recentWordCount * 45;

  // Prefer connected construction when board quality is comparable.
  const connectionScore = (candidate?.survivingLetters ?? 0) * 12;

  const lengthScore = candidate?.word.length ?? 0;

  // Avoid choosing a recently discovered word as the generated word
  // whenever a better alternative exists.
  const generatedWordPenalty = candidateIsRecent ? 500 : 0;

  return (
    freshWordScore +
    totalWordScore +
    connectionScore +
    lengthScore -
    repetitionPenalty -
    generatedWordPenalty
  );
}

function chooseCandidatePool(
  candidates: Candidate[],
  recentWords: ReadonlySet<string>,
): Candidate[] {
  const nonRecent = candidates.filter(
    (candidate) => !recentWords.has(candidate.word),
  );

  const source = nonRecent.length > 0 ? nonRecent : candidates;

  const connected = source.filter(
    (candidate) => candidate.survivingLetters >= 2,
  );

  const partial = source.filter(
    (candidate) => candidate.survivingLetters === 1,
  );

  const fresh = source.filter(
    (candidate) => candidate.survivingLetters === 0,
  );

  // Prefer connected candidates, but do not sacrifice recent-word
  // avoidance merely to force a connection.
  const preferredPool = connected.length
    ? connected
    : partial.length
      ? partial
      : fresh;

  return [...preferredPool].sort(
    (a, b) =>
      b.survivingLetters - a.survivingLetters ||
      b.word.length - a.word.length,
  );
}

export function generateEndlessReplacement(
  originalGrid: string[][],
  clearedCells: EndlessReplacementCell[],
  dictionary: ReadonlySet<string>,
  options: GeneratorOptions = {},
): EndlessReplacementResult {
  validateGrid(originalGrid);

  const rows = originalGrid.length;
  const cols = originalGrid[0].length;
  const cleared = new Set<string>();

  for (const cell of clearedCells) {
    if (
      !Number.isInteger(cell.row) ||
      !Number.isInteger(cell.col) ||
      cell.row < 0 ||
      cell.row >= rows ||
      cell.col < 0 ||
      cell.col >= cols
    ) {
      throw new Error("Cleared cell is outside the grid.");
    }

    const key = `${cell.row},${cell.col}`;

    if (cleared.has(key)) {
      throw new Error("Cleared cells contain duplicates.");
    }

    cleared.add(key);
  }

  if (!cleared.size) {
    const grid = cloneGrid(originalGrid);
    const count = findAvailableWords(grid, dictionary).size;

    return {
      grid,
      generatedWord: null,
      generatedCells: [],
      strategy: "random",
      availableWordCount: count,
      hasAvailableWords: count > 0,
      attempts: 0,
    };
  }

  const random = options.random ?? Math.random;
  const maxAttempts = Math.max(1, Math.floor(options.maxAttempts ?? 24));

  const maxWordLength = Math.max(
    3,
    Math.floor(options.maxWordLength ?? 8),
  );

  const recentWords = new Set(
    [...(options.recentWords ?? new Set<string>())].map((word) =>
      word.trim().toUpperCase(),
    ),
  );

  const words = normaliseDictionary(dictionary, maxWordLength);
  const wordSet = new Set(words);

  const candidates = findCandidates(originalGrid, cleared, words);
  const rankedPool = chooseCandidatePool(candidates, recentWords).slice(
    0,
    128,
  );

  let bestGrid: string[][] | null = null;
  let bestCandidate: Candidate | null = null;
  let bestCount = -1;
  let bestScore = Number.NEGATIVE_INFINITY;
  let attempts = 0;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    attempts++;

    const candidate = rankedPool.length
      ? rankedPool[randomIndex(random, rankedPool.length)]
      : null;

    const grid = createBoard(originalGrid, cleared, candidate, random);

    const evaluation = evaluateBoard(grid, wordSet, recentWords);
    const availableWordCount = evaluation.availableWords.size;

    const score = scoreBoard(evaluation, candidate, recentWords);

    if (
      score > bestScore ||
      (score === bestScore && availableWordCount > bestCount)
    ) {
      bestGrid = grid;
      bestCandidate = candidate;
      bestCount = availableWordCount;
      bestScore = score;
    }
  }

  const finalGrid =
    bestGrid ?? createBoard(originalGrid, cleared, null, random);

  const finalWords = findAvailableWords(finalGrid, wordSet);
  const finalCount = finalWords.size;

  return {
    grid: finalGrid,
    generatedWord: bestCandidate?.word ?? null,
    generatedCells: bestCandidate?.cells ?? [],
    strategy: candidateStrategy(bestCandidate),
    availableWordCount: finalCount,
    hasAvailableWords: finalCount > 0,
    attempts,
  };
}
