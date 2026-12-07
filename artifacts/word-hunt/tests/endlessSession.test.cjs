const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const cache = new Map();

function load(relativePath) {
  const fullPath = path.resolve(root, relativePath);
  if (cache.has(fullPath)) return cache.get(fullPath).exports;
  const source = fs.readFileSync(fullPath, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  }).outputText;
  const module = { exports: {} };
  cache.set(fullPath, module);
  new Function('require', 'module', 'exports', compiled)(
    name => name.startsWith('.')
      ? load(path.relative(root, path.resolve(path.dirname(fullPath), `${name}.ts`)))
      : require(name),
    module,
    module.exports,
  );
  return module.exports;
}

const {
  createInitialEndlessSession,
  EMPTY_ENDLESS_STATS,
  EndlessSession,
  recordEndlessWord,
  scoreEndlessWord,
} = load('game/endlessSession.ts');
const { generateEndlessReplacement } = load('game/endlessReplacementGenerator.ts');
const { findEndlessWords } = load('game/endlessWordFinder.ts');

function gridWith(word) {
  const grid = Array.from({ length: 8 }, () => Array(8).fill('X'));
  [...word].forEach((letter, col) => { grid[0][col] = letter; });
  return grid;
}

function unchangedReplacement(grid) {
  return {
    grid: grid.map(row => [...row]),
    generatedWord: null,
    generatedCells: [],
    strategy: 'random',
    availableWordCount: 1,
    hasAvailableWords: true,
    attempts: 1,
  };
}

const catForward = [
  { row: 0, col: 0 }, { row: 0, col: 1 }, { row: 0, col: 2 },
];
const catReverse = [...catForward].reverse();

test('creates a playable 8×8 starting board without category or persisted state', () => {
  const words = new Set([
    'HOUSE', 'WATER', 'APPLE', 'TIGER', 'PLANT', 'CHAIR', 'BREAD', 'MUSIC',
    'TRAIN', 'CLOUD', 'STONE', 'LIGHT', 'GARDEN', 'ORANGE', 'MARKET', 'FRIEND',
  ]);
  let seed = 123;
  const random = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const { session, availableWordCount } = createInitialEndlessSession(words, random);
  const board = session.board;

  assert.equal(board.length, 8);
  assert.ok(board.every(row => row.length === 8 && row.every(letter => /^[A-Z]$/.test(letter))));
  assert.ok(availableWordCount > 0);
  assert.ok(findEndlessWords(board, words).length > 0);
  board[0][0] = '?';
  assert.match(session.board[0][0], /^[A-Z]$/);
});

test('hints return an exact undiscovered placement, including reversed and diagonal words', () => {
  const reverse = gridWith('TAC');
  const reverseSession = new EndlessSession(reverse, 0);
  const horizontalHint = reverseSession.findHint(new Set(['CAT']), () => 0);
  assert.deepEqual(horizontalHint, {
    word: 'CAT',
    cells: [{ row: 0, col: 2 }, { row: 0, col: 1 }, { row: 0, col: 0 }],
  });

  const diagonal = Array.from({ length: 8 }, () => Array(8).fill('X'));
  diagonal[0][0] = 'T';
  diagonal[1][1] = 'A';
  diagonal[2][2] = 'C';
  const diagonalHint = new EndlessSession(diagonal, 0).findHint(new Set(['CAT']), () => 0);
  assert.deepEqual(diagonalHint, {
    word: 'CAT',
    cells: [{ row: 2, col: 2 }, { row: 1, col: 1 }, { row: 0, col: 0 }],
  });
});

test('hints exclude discovered words and return no hint when none remain', async () => {
  const grid = gridWith('CAT');
  [...'DOG'].forEach((letter, col) => { grid[1][col] = letter; });
  const session = new EndlessSession(grid, 0);
  const dictionary = new Set(['CAT', 'DOG']);
  const hint = session.findHint(dictionary, () => 0);
  assert.equal(hint.word, 'CAT');
  const accepted = await session.submitSelection(
    hint.cells, dictionary, async board => unchangedReplacement(board),
  );
  assert.equal(accepted.status, 'accepted');
  assert.equal(session.findHint(dictionary, () => 0).word, 'DOG');

  const dog = findEndlessWords(session.board, dictionary).find(word => word.word === 'DOG');
  await session.submitSelection(dog.cells, dictionary, async board => unchangedReplacement(board));
  assert.equal(session.findHint(dictionary), null);
});

test('shuffling preserves the current score and discovered-word history', async () => {
  const grid = gridWith('CAT');
  [...'DOG'].forEach((letter, col) => { grid[1][col] = letter; });
  const session = new EndlessSession(grid, 0);
  await session.submitSelection(
    catForward, new Set(['CAT', 'DOG']), async board => unchangedReplacement(board),
  );
  const previousStats = session.stats;
  const nextGrid = gridWith('CAT');
  [...'DOG'].forEach((letter, col) => { nextGrid[1][col] = letter; });
  assert.equal(session.replaceBoard(nextGrid), true);
  assert.deepEqual(session.board, nextGrid);
  assert.deepEqual(session.stats, previousStats);
  assert.deepEqual([...session.getRecentWords()], ['CAT']);
  assert.equal(session.findHint(new Set(['CAT', 'DOG']), () => 0).word, 'DOG');
});

test('shuffling rejects invalid grids and cannot replace an active or ended session', async () => {
  const session = new EndlessSession(gridWith('CAT'), 0);
  const original = session.board;
  assert.throws(() => session.replaceBoard([['A']]), /8×8/);
  assert.deepEqual(session.board, original);

  let release;
  const pending = session.submitSelection(catForward, new Set(['CAT']), () =>
    new Promise(resolve => { release = resolve; }),
  );
  assert.equal(session.replaceBoard(gridWith('DOG')), false);
  release(unchangedReplacement(original));
  await pending;
  session.end(1);
  assert.equal(session.replaceBoard(gridWith('DOG')), false);
});

test('accepts forward and reverse selections in the dictionary', async () => {
  for (const cells of [catForward, catReverse]) {
    const session = new EndlessSession(gridWith('CAT'), 1000);
    const result = await session.submitSelection(
      cells,
      new Set(['CAT']),
      async board => unchangedReplacement(board),
    );
    assert.equal(result.status, 'accepted');
    assert.equal(result.word, 'CAT');
    assert.equal(session.stats.score, 5);
  }
});

test('accepts the exact selected spelling when both reverse words are valid', async () => {
  const dictionary = new Set(['STOP', 'POTS']);
  const grid = gridWith('STOP');
  const stopCells = [
    { row: 0, col: 0 },
    { row: 0, col: 1 },
    { row: 0, col: 2 },
    { row: 0, col: 3 },
  ];
  const potsCells = [...stopCells].reverse();

  const session = new EndlessSession(grid, 0);
  const stopResult = await session.submitSelection(
    stopCells,
    dictionary,
    async board => unchangedReplacement(board),
  );
  assert.equal(stopResult.status, 'accepted');
  assert.equal(stopResult.word, 'STOP');

  const potsResult = await session.submitSelection(
    potsCells,
    dictionary,
    async board => unchangedReplacement(board),
  );
  assert.equal(potsResult.status, 'accepted');
  assert.equal(potsResult.word, 'POTS');

  const duplicate = await session.submitSelection(
    potsCells,
    dictionary,
    async board => unchangedReplacement(board),
  );
  assert.deepEqual(duplicate, { status: 'duplicate' });

  const duplicateStop = await session.submitSelection(
    stopCells,
    dictionary,
    async board => unchangedReplacement(board),
  );
  assert.deepEqual(duplicateStop, { status: 'duplicate' });
});

test('rejects invalid and non-straight selections', async () => {
  const dictionary = new Set(['CAT']);
  const session = new EndlessSession(gridWith('DOG'), 0);
  const invalidWord = await session.submitSelection(
    catForward, dictionary, async board => unchangedReplacement(board),
  );
  const bentLine = await session.submitSelection(
    [{ row: 0, col: 0 }, { row: 0, col: 1 }, { row: 1, col: 2 }],
    dictionary,
    async board => unchangedReplacement(board),
  );
  assert.deepEqual(invalidWord, { status: 'invalid' });
  assert.deepEqual(bentLine, { status: 'invalid' });
  assert.equal(session.stats.wordsDiscovered, 0);
});

test('blocks concurrent selection and calls replacement once for a valid word', async () => {
  const session = new EndlessSession(gridWith('CAT'), 0);
  let calls = 0;
  let releaseReplacement;
  const replacementPromise = new Promise(resolve => { releaseReplacement = resolve; });
  const replace = async board => {
    calls += 1;
    return replacementPromise.then(() => unchangedReplacement(board));
  };

  const first = session.submitSelection(catForward, new Set(['CAT']), replace);
  assert.equal(session.isReplacing, true);
  const blocked = await session.submitSelection(catForward, new Set(['CAT']), replace);
  assert.deepEqual(blocked, { status: 'busy' });
  assert.equal(calls, 1);

  releaseReplacement();
  assert.equal((await first).status, 'accepted');
  assert.equal(session.isReplacing, false);
});

test('rejects duplicate discoveries without requesting another replacement', async () => {
  const session = new EndlessSession(gridWith('CAT'), 0);
  let calls = 0;
  const replace = async board => {
    calls += 1;
    return unchangedReplacement(board);
  };
  await session.submitSelection(catForward, new Set(['CAT']), replace);
  const duplicate = await session.submitSelection(catForward, new Set(['CAT']), replace);
  assert.deepEqual(duplicate, { status: 'duplicate' });
  assert.equal(calls, 1);
});

test('replacement preserves survivors and commits only after successful generation', async () => {
  const dictionary = new Set(['CAT', 'COT', 'CUT']);
  const grid = gridWith('CAT');
  const before = grid.map(row => [...row]);
  const session = new EndlessSession(grid, 0);
  const result = await session.submitSelection(
    catForward,
    dictionary,
    async (board, cells, words, recentWords) => generateEndlessReplacement(
      board, cells, words, { random: () => 0.5, recentWords },
    ),
  );

  assert.equal(result.status, 'accepted');
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      if (!(row === 0 && col < 3)) assert.equal(session.board[row][col], before[row][col]);
    }
  }
  assert.deepEqual(grid, before);
});

test('keeps the original board and score if replacement fails or changes a survivor', async () => {
  for (const replace of [
    async () => { throw new Error('generator failure'); },
    async board => {
      const result = unchangedReplacement(board);
      result.grid[7][7] = 'A';
      return result;
    },
  ]) {
    const session = new EndlessSession(gridWith('CAT'), 0);
    const before = session.board;
    await assert.rejects(session.submitSelection(catForward, new Set(['CAT']), replace));
    assert.deepEqual(session.board, before);
    assert.deepEqual(session.stats, EMPTY_ENDLESS_STATS);
    assert.equal(session.isReplacing, false);
  }
});

test('scores word-length tiers and produces final session statistics and duration', async () => {
  assert.deepEqual(
    ['CAT', 'BEAR', 'APPLE', 'ORANGE', 'ANIMALS', 'HOSPITAL'].map(scoreEndlessWord),
    [5, 5, 7, 7, 10, 10],
  );
  assert.equal(scoreEndlessWord('AT'), 0);
  assert.equal(scoreEndlessWord('NOTEBOOKS'), 0);
  assert.deepEqual(recordEndlessWord(EMPTY_ENDLESS_STATS, 'CAT'), {
    score: 5,
    wordsDiscovered: 1,
    longestWord: 'CAT',
    latestWord: 'CAT',
  });

  const session = new EndlessSession(gridWith('CAT'), 1000);
  await session.submitSelection(
    catForward, new Set(['CAT']), async board => unchangedReplacement(board),
  );
  const result = session.end(66000);
  assert.deepEqual(result, {
    stats: { score: 5, wordsDiscovered: 1, longestWord: 'CAT', latestWord: 'CAT' },
    durationSeconds: 65,
  });
  assert.deepEqual(
    await session.submitSelection(catForward, new Set(['CAT']), async board => unchangedReplacement(board)),
    { status: 'ended' },
  );
});
