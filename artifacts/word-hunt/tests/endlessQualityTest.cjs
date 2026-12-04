
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { performance } = require('node:perf_hooks');

const ROOT = path.resolve(__dirname, '..');

const GRID_SIZE = 8;
const SESSION_COUNT = 100;
const TURNS_PER_SESSION = 50;
const RECENT_WORD_WINDOW = 20;
const SEED = 20261205;

function loadModule(relativePath) {
  const source = fs.readFileSync(path.join(ROOT, relativePath), 'utf8');

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  }).outputText;

  const module = { exports: {} };

  new Function('require', 'module', 'exports', compiled)(
    require,
    module,
    module.exports,
  );

  return module.exports;
}

const { DAILY_WORDS } = loadModule('data/dailyWords.ts');
const { findEndlessWords } = loadModule('game/endlessWordFinder.ts');
const { generateEndlessReplacement } = loadModule(
  'game/endlessReplacementGenerator.ts',
);
const { generateEndlessInitialBoard } = loadModule(
  'game/endlessInitialBoard.ts',
);

const DICTIONARY = new Set(
  DAILY_WORDS
    .map(word => word.trim().toUpperCase())
    .filter(word => /^[A-Z]{3,8}$/.test(word)),
);

function createRandom(seed) {
  let state = seed >>> 0;

  return function random() {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const random = createRandom(SEED);

function percentile(values, percent) {
  if (!values.length) return 0;

  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(
    sorted.length - 1,
    Math.ceil(sorted.length * percent) - 1,
  );

  return sorted[index];
}

function average(values) {
  if (!values.length) return 0;

  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function sameCells(a, b) {
  return (
    a.length === b.length &&
    a.every((cell, index) =>
      cell.row === b[index].row &&
      cell.col === b[index].col
    )
  );
}

function generatedWordIsDiscoverable(result) {
  if (!result.generatedWord) return true;

  const foundWords = findEndlessWords(result.grid, DICTIONARY);
  const reversedCells = [...result.generatedCells].reverse();

  return foundWords.some(found =>
    found.word === result.generatedWord &&
    (
      sameCells(found.cells, result.generatedCells) ||
      sameCells(found.cells, reversedCells)
    )
  );
}

function addRecentWord(recentWords, word) {
  recentWords.push(word);

  while (recentWords.length > RECENT_WORD_WINDOW) {
    recentWords.shift();
  }
}

const strategyCounts = {
  connected: 0,
  partial: 0,
  fresh: 0,
  random: 0,
};

const wordLengthCounts = {};
const availableWordCounts = [];
const generationTimes = [];
const initialBoardAttempts = [];
const repeatedWords = [];
const uniqueWordsPerSession = [];
const recentGeneratedWordAvoidance = [];

let sessionsStarted = 0;
let initialBoardFailures = 0;
let totalWordsDiscovered = 0;
let totalReplacements = 0;
let totalRepeatedDiscoveries = 0;
let totalGenerationAttempts = 0;
let preservationFailures = 0;
let invalidGridFailures = 0;
let generatedWordFailures = 0;
let discoveryFailures = 0;
let deadBoards = 0;

for (let session = 0; session < SESSION_COUNT; session++) {
  let initial;

  try {
    initial = generateEndlessInitialBoard(DICTIONARY, {
      size: GRID_SIZE,
      targetWords: 8,
      maxAttempts: 100,
      maxWordLength: 8,
      random,
    });
  } catch (error) {
    console.error('Initial board error:', error.message);
    initialBoardFailures++;
    continue;
  }

  if (
    !initial ||
    !initial.grid ||
    findEndlessWords(initial.grid, DICTIONARY).length === 0
  ) {
    initialBoardFailures++;
    continue;
  }

  sessionsStarted++;
  initialBoardAttempts.push(initial.attempts || 0);

  let grid = initial.grid;
  const sessionWords = new Set();
  const recentWords = [];

  for (let turn = 0; turn < TURNS_PER_SESSION; turn++) {
    const availableWords = findEndlessWords(grid, DICTIONARY);

    if (!availableWords.length) {
      deadBoards++;
      break;
    }

    const selected =
      availableWords[Math.floor(random() * availableWords.length)];

    totalWordsDiscovered++;
    totalReplacements++;

    wordLengthCounts[selected.word.length] =
      (wordLengthCounts[selected.word.length] || 0) + 1;

    if (sessionWords.has(selected.word)) {
      totalRepeatedDiscoveries++;
      repeatedWords.push(selected.word);
    }

    sessionWords.add(selected.word);

    // Record the word just discovered so the next replacement
    // attempts to avoid generating recently discovered words.
    addRecentWord(recentWords, selected.word);

    const clearedKeys = new Set(
      selected.cells.map(cell => `${cell.row},${cell.col}`),
    );

    const survivingLetters = grid.map(row => [...row]);

    for (const cell of selected.cells) {
      survivingLetters[cell.row][cell.col] = '';
    }

    const start = performance.now();
    let result;

    try {
      result = generateEndlessReplacement(
        grid,
        selected.cells,
        DICTIONARY,
        {
          random,
          maxAttempts: 24,
          minimumAvailableWords: 1,
          maxWordLength: 8,
          recentWords: [...recentWords],
        },
      );
    } catch (error) {
      console.error('Replacement error:', error.message);
      invalidGridFailures++;
      break;
    }

    generationTimes.push(performance.now() - start);
    totalGenerationAttempts += result.attempts || 0;

    strategyCounts[result.strategy] =
      (strategyCounts[result.strategy] || 0) + 1;

    if (result.generatedWord) {
      recentGeneratedWordAvoidance.push(
        recentWords.includes(result.generatedWord),
      );
    }

    if (
      !result.grid ||
      result.grid.length !== GRID_SIZE ||
      result.grid.some(row =>
        row.length !== GRID_SIZE ||
        row.some(letter => !/^[A-Z]$/.test(letter))
      )
    ) {
      invalidGridFailures++;
      break;
    }

    let preserved = true;

    for (let row = 0; row < GRID_SIZE; row++) {
      for (let col = 0; col < GRID_SIZE; col++) {
        if (
          !clearedKeys.has(`${row},${col}`) &&
          result.grid[row][col] !== survivingLetters[row][col]
        ) {
          preserved = false;
        }
      }
    }

    if (!preserved) preservationFailures++;

    if (!generatedWordIsDiscoverable(result)) {
      generatedWordFailures++;
    }

    const nextAvailableWords = findEndlessWords(
      result.grid,
      DICTIONARY,
    );

    availableWordCounts.push(nextAvailableWords.length);

    if (nextAvailableWords.length === 0) {
      discoveryFailures++;
    }

    if (result.hasAvailableWords !== (nextAvailableWords.length > 0)) {
      discoveryFailures++;
    }

    grid = result.grid;
  }

  uniqueWordsPerSession.push(sessionWords.size);

  if ((session + 1) % 10 === 0) {
    console.log(`Completed ${session + 1}/${SESSION_COUNT} sessions`);
  }
}

const uniqueRepeatedWords = new Set(repeatedWords);

const recentGeneratedWordRepeats =
  recentGeneratedWordAvoidance.filter(Boolean).length;

console.log('\n======================================');
console.log('       ENDLESS HUNT QUALITY TEST');
console.log('======================================\n');

console.log(`Dictionary entries: ${DICTIONARY.size}`);
console.log(`Grid size: ${GRID_SIZE}x${GRID_SIZE}`);
console.log(`Sessions requested: ${SESSION_COUNT}`);
console.log(`Sessions started: ${sessionsStarted}`);
console.log(`Initial board failures: ${initialBoardFailures}`);
console.log(`Maximum turns per session: ${TURNS_PER_SESSION}`);
console.log(`Recent-word avoidance window: ${RECENT_WORD_WINDOW}`);
console.log(`Words discovered: ${totalWordsDiscovered}`);
console.log(`Replacement attempts: ${totalReplacements}`);

console.log('\n--- Replacement strategies ---');

for (const [strategy, count] of Object.entries(strategyCounts)) {
  const percentage = totalReplacements
    ? (count / totalReplacements) * 100
    : 0;

  console.log(`${strategy}: ${count} (${percentage.toFixed(2)}%)`);
}

console.log('\n--- Available words after replacement ---');
console.log(`Average: ${average(availableWordCounts).toFixed(2)}`);
console.log(`Minimum: ${availableWordCounts.length ? Math.min(...availableWordCounts) : 0}`);
console.log(`Median: ${percentile(availableWordCounts, 0.5).toFixed(2)}`);
console.log(`95th percentile: ${percentile(availableWordCounts, 0.95).toFixed(2)}`);
console.log(`Maximum: ${availableWordCounts.length ? Math.max(...availableWordCounts) : 0}`);

console.log('\n--- Discovered word lengths ---');

for (const length of Object.keys(wordLengthCounts).sort((a, b) => Number(a) - Number(b))) {
  const count = wordLengthCounts[length];
  const percentage = totalWordsDiscovered
    ? (count / totalWordsDiscovered) * 100
    : 0;

  console.log(`${length} letters: ${count} (${percentage.toFixed(2)}%)`);
}

console.log('\n--- Repetition ---');
console.log(`Repeated discoveries: ${totalRepeatedDiscoveries}`);
console.log(`Unique repeated words: ${uniqueRepeatedWords.size}`);
console.log(`Average unique words per session: ${average(uniqueWordsPerSession).toFixed(2)}`);

console.log('\n--- Recent generated-word avoidance ---');
console.log(`Generated words checked: ${recentGeneratedWordAvoidance.length}`);
console.log(`Generated words also in recent history: ${recentGeneratedWordRepeats}`);
console.log(
  `Recent-history repeat rate: ${recentGeneratedWordAvoidance.length
    ? (recentGeneratedWordRepeats / recentGeneratedWordAvoidance.length * 100).toFixed(2)
    : '0.00'
  }%`,
);

console.log('\n--- Initial board generation ---');
console.log(`Average attempts: ${average(initialBoardAttempts).toFixed(2)}`);
console.log(`Maximum attempts: ${initialBoardAttempts.length ? Math.max(...initialBoardAttempts) : 0}`);

console.log('\n--- Reliability ---');
console.log(`Initial board failures: ${initialBoardFailures}`);
console.log(`Dead boards: ${deadBoards}`);
console.log(`Surviving-letter failures: ${preservationFailures}`);
console.log(`Invalid-grid failures: ${invalidGridFailures}`);
console.log(`Generated-word failures: ${generatedWordFailures}`);
console.log(`Word-discovery failures: ${discoveryFailures}`);

console.log('\n--- Generation performance ---');
console.log(`Average: ${average(generationTimes).toFixed(3)} ms`);
console.log(`95th percentile: ${percentile(generationTimes, 0.95).toFixed(3)} ms`);
console.log(`Maximum: ${generationTimes.length ? Math.max(...generationTimes).toFixed(3) : '0.000'} ms`);
console.log(`Average generator attempts: ${average(
  totalReplacements ? [totalGenerationAttempts / totalReplacements] : [],
).toFixed(2)}`);

const totalFailures =
  initialBoardFailures +
  preservationFailures +
  invalidGridFailures +
  generatedWordFailures +
  discoveryFailures;

const successfulReplacements =
  totalReplacements -
  preservationFailures -
  invalidGridFailures -
  generatedWordFailures -
  discoveryFailures;

console.log('\n======================================');
console.log('             TEST SUMMARY');
console.log('======================================');
console.log(`Total reliability failures: ${totalFailures}`);
console.log(
  `Replacement success rate: ${totalReplacements
    ? (successfulReplacements / totalReplacements * 100).toFixed(2)
    : '0.00'
  }%`,
);
console.log('======================================\n');
