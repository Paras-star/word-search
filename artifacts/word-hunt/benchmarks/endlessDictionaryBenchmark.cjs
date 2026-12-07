const path = require('node:path');
const { performance } = require('node:perf_hooks');

const root = path.resolve(__dirname, '..');
const loadModule = require('../tests/loadTsModule.cjs')(root);
const { getEndlessDictionaryIndex, EndlessDictionaryIndex } =
  loadModule('game/endlessDictionaryIndex.ts');
const { generateEndlessInitialBoard } =
  loadModule('game/endlessInitialBoard.ts');
const { generateEndlessReplacement } =
  loadModule('game/endlessReplacementGenerator.ts');
const { generateEndlessShuffleBoard } =
  loadModule('game/endlessShuffle.ts');
const { findEndlessWords } =
  loadModule('game/endlessWordFinder.ts');

const GRID_SIZE = 8;
const WORD_LENGTH = 5;
const DICTIONARY_SIZES = [431, 10_000, 30_000, 60_000];
const DEFAULT_ITERATIONS = 20;
const BASE_SEED = 0x5eed1234;
const CLEARED_CELLS = [
  { row: 0, col: 0 },
  { row: 0, col: 1 },
  { row: 0, col: 2 },
  { row: 0, col: 3 },
];

function parseIterations() {
  const value = Number(process.argv[2] ?? DEFAULT_ITERATIONS);
  if (!Number.isInteger(value) || value < 1 || value > 100) {
    throw new Error('Pass an iteration count from 1 through 100.');
  }
  return value;
}

function createRandom(seed) {
  let state = seed >>> 0;

  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function makeSyntheticDictionary(size) {
  const words = new Set();

  for (let value = 0; value < size; value += 1) {
    let remaining = value;
    let word = '';

    for (let index = 0; index < WORD_LENGTH; index += 1) {
      word = String.fromCharCode(65 + remaining % 26) + word;
      remaining = Math.floor(remaining / 26);
    }

    words.add(word);
  }

  return words;
}

function percentile(values, percent) {
  if (!values.length) return 0;
  const sorted = [...values].sort((first, second) => first - second);
  const index = Math.min(
    sorted.length - 1,
    Math.ceil(sorted.length * percent) - 1,
  );
  return sorted[index];
}

function summarize(samples) {
  const times = samples.map(sample => sample.ms);

  return {
    samples: samples.length,
    meanMs: Number(
      (times.reduce((sum, value) => sum + value, 0) / times.length).toFixed(3),
    ),
    p95Ms: Number(percentile(times, 0.95).toFixed(3)),
    maxMs: Number(Math.max(...times).toFixed(3)),
  };
}

function measure(iterations, operation) {
  const samples = [];

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const startedAt = performance.now();
    let value;
    let error = null;

    try {
      value = operation(iteration);
    } catch (caught) {
      error = caught instanceof Error ? caught.message : String(caught);
    }

    samples.push({
      ms: performance.now() - startedAt,
      value,
      error,
    });
  }

  return {
    ...summarize(samples),
    samples,
  };
}

function summarizeAttempts(samples, readAttempts) {
  const attempts = samples
    .filter(sample => sample.value)
    .map(sample => readAttempts(sample.value));

  if (!attempts.length) return { mean: null, max: null };

  return {
    mean: Number(
      (attempts.reduce((sum, value) => sum + value, 0) / attempts.length)
        .toFixed(2),
    ),
    max: Math.max(...attempts),
  };
}

function summarizeRate(samples, predicate) {
  const successes = samples.filter(sample => sample.value && predicate(sample.value))
    .length;
  const failures = samples.length - successes;

  return {
    successCount: successes,
    failureCount: failures,
    successRate: Number((successes / samples.length).toFixed(4)),
  };
}

function benchmarkSize(size, iterations, dictionary = makeSyntheticDictionary(size)) {
  const seedFor = iteration => (BASE_SEED + iteration * 9973 + size) >>> 0;
  const creationTimes = [];
  const fullCreationTimes = [];
  // Keep only timing values, not 100 large index instances.
  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const startedAt = performance.now();
    const index = new EndlessDictionaryIndex(dictionary);
    creationTimes.push({ ms: performance.now() - startedAt });
    const length = index.words[0].length;
    index.forEachMatch(length, [{ index: 0, letter: 'A' }], () => false);
    fullCreationTimes.push({ ms: performance.now() - startedAt });
  }
  const reusableIndex = getEndlessDictionaryIndex(dictionary);
  reusableIndex.forEachMatch(
    reusableIndex.words[0].length,
    [{ index: 0, letter: 'A' }],
    () => false,
  );

  const initialBoard = measure(iterations, iteration =>
    generateEndlessInitialBoard(dictionary, {
      size: GRID_SIZE,
      targetWords: 8,
      maxAttempts: 100,
      maxWordLength: 8,
      random: createRandom(seedFor(iteration)),
    }),
  );

  // Prepare a stable board outside the timed paths shared by later operations.
  const prepared = generateEndlessInitialBoard(dictionary, {
    size: GRID_SIZE,
    targetWords: 8,
    maxAttempts: 100,
    maxWordLength: 8,
    random: createRandom(seedFor(iterations + 1)),
  });
  const dictionaryIndex = getEndlessDictionaryIndex(dictionary);
  const recentWords = new Set(
    [...dictionaryIndex.words].slice(0, Math.min(20, dictionaryIndex.words.length)),
  );
  const fixtures = process.argv.includes('--actual')
    ? initialBoard.samples.map((sample, iteration) => {
      if (!sample.value) throw new Error('Cannot prepare a failed initial board.');
      const grid = sample.value.grid;
      const found = findEndlessWords(grid, dictionary);
      return { grid, cells: found[iteration % found.length].cells };
    })
    : Array.from({ length: iterations }, () => ({
      grid: prepared.grid, cells: CLEARED_CELLS,
    }));

  const wordDiscovery = measure(iterations, iteration =>
    findEndlessWords(fixtures[iteration].grid, dictionaryIndex.wordsSet),
  );

  const replacement = measure(iterations, iteration =>
    generateEndlessReplacement(
      fixtures[iteration].grid,
      fixtures[iteration].cells,
      dictionary,
      {
        random: createRandom(seedFor(iteration + 2 * iterations)),
        maxAttempts: 24,
        minimumAvailableWords: 1,
        maxWordLength: 8,
        recentWords,
      },
    ),
  );

  const shuffle = measure(iterations, iteration =>
    generateEndlessShuffleBoard(dictionary, {
      random: createRandom(seedFor(iteration + 3 * iterations)),
      recentWords,
      currentGrid: prepared.grid,
      maxCandidates: 32,
    }),
  );

  const initialRate = summarizeRate(
    initialBoard.samples,
    result =>
      Array.isArray(result.grid) &&
      findEndlessWords(result.grid, dictionaryIndex.wordsSet).length > 0,
  );
  const replacementRate = summarizeRate(
    replacement.samples,
    result => result.hasAvailableWords,
  );
  const shuffleRate = summarizeRate(
    shuffle.samples,
    result => result.availableWordCount > 0,
  );

  return {
    dictionarySize: size,
    data: process.argv.includes('--actual')
      ? 'Bundled expanded English production dictionary'
      : `first ${size} base-26 ${WORD_LENGTH}-letter strings`,
    dictionaryIndexCreation: summarize(creationTimes),
    fullPositionalIndexCreation: summarize(fullCreationTimes),
    initialBoard: {
      ...summarize(initialBoard.samples),
      attempts: summarizeAttempts(initialBoard.samples, result => result.attempts),
      success: initialRate,
      deadBoardCount: initialBoard.samples.filter(sample =>
        sample.value &&
        findEndlessWords(sample.value.grid, dictionaryIndex.wordsSet).length === 0,
      ).length,
    },
    singleReplacement: {
      ...summarize(replacement.samples),
      attempts: summarizeAttempts(replacement.samples, result => result.attempts),
      success: replacementRate,
      deadBoardCount: replacement.samples.filter(sample =>
        sample.value && !sample.value.hasAvailableWords,
      ).length,
    },
    fullShuffle: {
      ...summarize(shuffle.samples),
      attempts: summarizeAttempts(shuffle.samples, result => result.attempts),
      success: shuffleRate,
      deadBoardCount: shuffle.samples.filter(sample =>
        sample.value && sample.value.availableWordCount === 0,
      ).length,
      errors: shuffle.samples
        .filter(sample => sample.error)
        .map(sample => sample.error),
    },
    wordDiscovery: {
      ...summarize(wordDiscovery.samples),
      meanFoundPlacements: Number((
        wordDiscovery.samples.reduce(
          (sum, sample) => sum + sample.value.length,
          0,
        ) / wordDiscovery.samples.length
      ).toFixed(2)),
    },
  };
}

function main() {
  const iterations = parseIterations();
  const actual = process.argv.includes('--actual');
  const production = actual
    ? loadModule('game/endlessDictionary.ts').ENDLESS_DICTIONARY : null;
  const results = actual
    ? [benchmarkSize(production.size, iterations, production)]
    : DICTIONARY_SIZES.map(size => benchmarkSize(size, iterations));

  process.stdout.write(`${JSON.stringify({
    benchmark: actual
      ? 'Endless Hunt actual English dictionary benchmark'
      : 'Endless Hunt synthetic dictionary benchmark',
    node: process.version,
    platform: `${process.platform}-${process.arch}`,
    iterations,
    seed: BASE_SEED,
    grid: `${GRID_SIZE}x${GRID_SIZE}`,
    replacementAttempts: 24,
    replacementFixture: actual
      ? 'A discoverable word on each separately seeded initial board; fixtures prepared outside timing.'
      : 'Four fixed cleared cells on one seeded initial board.',
    note: actual
      ? 'Node/Linux measurements, not mobile performance. Separate cold index creation and warm gameplay operations; JSON parsing/import is not timed.'
      : 'Synthetic timing indicates algorithm scaling, not English-list performance.',
    results,
  }, null, 2)}\n`);
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
