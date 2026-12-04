
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(
  path.join(root, 'game/endlessWordFinder.ts'),
  'utf8',
);

const compiled = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.CommonJS,
  },
}).outputText;

const finderModule = { exports: {} };

new Function(
  'exports',
  'module',
  compiled,
)(finderModule.exports, finderModule);

const { findEndlessWords } = finderModule.exports;

const dictionary = new Set([
  'CAT',
  'DOG',
  'CAR',
  'SUN',
  'STAR',
  'TAR',
]);

function wordsIn(grid, words = dictionary) {
  return findEndlessWords(grid, words);
}

test('finds horizontal words', () => {
  const result = wordsIn([
    ['C', 'A', 'T'],
    ['X', 'X', 'X'],
    ['X', 'X', 'X'],
  ]);

  assert.ok(result.some(item => item.word === 'CAT'));
});

test('finds vertical words', () => {
  const result = wordsIn([
    ['C', 'X', 'X'],
    ['A', 'X', 'X'],
    ['T', 'X', 'X'],
  ]);

  assert.ok(result.some(item => item.word === 'CAT'));
});

test('finds diagonal words', () => {
  const result = wordsIn([
    ['C', 'X', 'X'],
    ['X', 'A', 'X'],
    ['X', 'X', 'T'],
  ]);

  assert.ok(result.some(item => item.word === 'CAT'));
});

test('finds words in reverse direction only once', () => {
  const result = wordsIn([
    ['T', 'A', 'C'],
    ['X', 'X', 'X'],
    ['X', 'X', 'X'],
  ]);

  assert.equal(
    result.filter(item =>
      item.word === 'CAT' || item.word === 'TAC'
    ).length,
    1,
  );
});

test('rejects words absent from the dictionary', () => {
  const result = wordsIn([
    ['B', 'A', 'T'],
    ['X', 'X', 'X'],
    ['X', 'X', 'X'],
  ]);

  assert.equal(result.length, 0);
});

test('returns exact cell coordinates', () => {
  const result = wordsIn([
    ['X', 'X', 'X'],
    ['C', 'A', 'T'],
    ['X', 'X', 'X'],
  ]);

  const cat = result.find(item => item.word === 'CAT');

  assert.deepEqual(cat.cells, [
    { row: 1, col: 0 },
    { row: 1, col: 1 },
    { row: 1, col: 2 },
  ]);
});

test('does not modify the input grid', () => {
  const grid = [
    ['C', 'A', 'T'],
    ['X', 'X', 'X'],
    ['X', 'X', 'X'],
  ];

  const original = structuredClone(grid);

  wordsIn(grid);

  assert.deepEqual(grid, original);
});

test('ignores words shorter than the minimum length', () => {
  const result = findEndlessWords(
    [['C', 'A', 'T']],
    new Set(['CA', 'CAT']),
    4,
  );

  assert.equal(result.length, 0);
});

test('rejects non-rectangular grids', () => {
  assert.throws(
    () => wordsIn([['C', 'A'], ['T']]),
    /rectangular/,
  );
});
