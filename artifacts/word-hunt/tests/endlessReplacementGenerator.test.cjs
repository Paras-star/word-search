
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(
  path.join(root, 'game/endlessReplacementGenerator.ts'),
  'utf8',
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.CommonJS,
  },
}).outputText;

const generatorModule = { exports: {} };

new Function('exports', 'module', compiled)(
  generatorModule.exports,
  generatorModule,
);

const { generateEndlessReplacement } = generatorModule.exports;

const dictionary = new Set(['CAT', 'DOG', 'SUN', 'STAR']);

const fixedRandom = () => 0.5;

test('preserves every surviving letter', () => {
  const grid = [
    ['C', 'A', 'T'],
    ['D', 'O', 'G'],
    ['S', 'U', 'N'],
  ];

  const result = generateEndlessReplacement(
    grid,
    [{ row: 0, col: 1 }],
    dictionary,
    { random: fixedRandom },
  );

  assert.equal(result.grid[0][0], 'C');
  assert.equal(result.grid[0][2], 'T');
  assert.deepEqual(result.grid[1], ['D', 'O', 'G']);
  assert.deepEqual(result.grid[2], ['S', 'U', 'N']);
});

test('creates a connected word using two surviving letters', () => {
  const grid = [
    ['C', 'Z', 'T'],
    ['Z', 'Z', 'Z'],
    ['Z', 'Z', 'Z'],
  ];

  const result = generateEndlessReplacement(
    grid,
    [{ row: 0, col: 1 }],
    new Set(['CAT']),
    { random: fixedRandom },
  );

  assert.equal(result.strategy, 'connected');
  assert.equal(result.generatedWord, 'CAT');
  assert.equal(result.grid[0][1], 'A');
  assert.equal(result.hasAvailableWords, true);
});

test('uses partial connection when only one surviving letter is available', () => {
  const grid = [
    ['C', 'Z', 'Z'],
    ['Z', 'Z', 'Z'],
    ['Z', 'Z', 'Z'],
  ];

  const result = generateEndlessReplacement(
    grid,
    [
      { row: 0, col: 1 },
      { row: 0, col: 2 },
    ],
    new Set(['CAT']),
    { random: fixedRandom },
  );

  assert.equal(result.strategy, 'partial');
  assert.equal(result.generatedWord, 'CAT');
  assert.equal(result.grid[0][0], 'C');
  assert.equal(result.hasAvailableWords, true);
});

test('creates a fresh word when no surviving letters can connect', () => {
  const grid = [
    ['Z', 'Z', 'Z'],
    ['Z', 'Z', 'Z'],
    ['Z', 'Z', 'Z'],
  ];

  const result = generateEndlessReplacement(
    grid,
    [
      { row: 0, col: 0 },
      { row: 0, col: 1 },
      { row: 0, col: 2 },
    ],
    new Set(['CAT']),
    { random: fixedRandom },
  );

  assert.equal(result.strategy, 'fresh');
  assert.equal(result.generatedWord, 'CAT');
  assert.equal(result.hasAvailableWords, true);
});

test('fills every cleared cell', () => {
  const grid = [
    ['C', 'A', 'T'],
    ['D', 'O', 'G'],
    ['S', 'U', 'N'],
  ];

  const result = generateEndlessReplacement(
    grid,
    [
      { row: 0, col: 1 },
      { row: 1, col: 1 },
      { row: 2, col: 1 },
    ],
    dictionary,
    { random: fixedRandom },
  );

  for (const row of result.grid) {
    for (const letter of row) {
      assert.match(letter, /^[A-Z]$/);
    }
  }
});

test('does not mutate the original grid', () => {
  const grid = [
    ['C', 'A', 'T'],
    ['D', 'O', 'G'],
    ['S', 'U', 'N'],
  ];

  const original = structuredClone(grid);

  generateEndlessReplacement(
    grid,
    [{ row: 0, col: 1 }],
    dictionary,
    { random: fixedRandom },
  );

  assert.deepEqual(grid, original);
});

test('produces identical results with the same random sequence', () => {
  const grid = [
    ['C', 'Z', 'T'],
    ['Z', 'Z', 'Z'],
    ['Z', 'Z', 'Z'],
  ];

  const createRandom = () => {
    let seed = 12345;

    return () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
  };

  const first = generateEndlessReplacement(
    grid,
    [{ row: 0, col: 1 }],
    dictionary,
    { random: createRandom() },
  );

  const second = generateEndlessReplacement(
    grid,
    [{ row: 0, col: 1 }],
    dictionary,
    { random: createRandom() },
  );

  assert.deepEqual(first, second);
});

test('respects the maximum generation attempt limit', () => {
  const result = generateEndlessReplacement(
    [
      ['C', 'A', 'T'],
      ['D', 'O', 'G'],
      ['S', 'U', 'N'],
    ],
    [{ row: 0, col: 1 }],
    new Set(['IMPOSSIBLE']),
    {
      random: fixedRandom,
      maxAttempts: 3,
      minimumAvailableWords: 99,
    },
  );

  assert.equal(result.attempts, 3);
  assert.equal(result.hasAvailableWords, false);
});

test('rejects cleared cells outside the grid', () => {
  assert.throws(
    () => generateEndlessReplacement(
      [['C', 'A'], ['T', 'D']],
      [{ row: 5, col: 5 }],
      dictionary,
    ),
    /outside the grid/,
  );
});

test('rejects duplicate cleared cells', () => {
  assert.throws(
    () => generateEndlessReplacement(
      [['C', 'A'], ['T', 'D']],
      [
        { row: 0, col: 0 },
        { row: 0, col: 0 },
      ],
      dictionary,
    ),
    /duplicates/,
  );
});

test('generates words using surviving letters in reverse orientation', () => {
  const grid = [
    ['T', 'Z', 'Z'],
    ['Z', 'Z', 'Z'],
    ['Z', 'Z', 'Z'],
  ];

  const result = generateEndlessReplacement(
    grid,
    [
      { row: 0, col: 1 },
      { row: 0, col: 2 },
    ],
    new Set(['CAT']),
    { random: fixedRandom },
  );

  assert.equal(result.strategy, 'partial');
  assert.equal(result.generatedWord, 'CAT');
  assert.equal(result.grid[0][0], 'T');
  assert.equal(result.grid[0][1], 'A');
  assert.equal(result.grid[0][2], 'C');
  assert.equal(result.hasAvailableWords, true);
});
