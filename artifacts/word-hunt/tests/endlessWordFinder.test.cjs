
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const loadModule = require('./loadTsModule.cjs')(root);
const { findEndlessWords } = loadModule('game/endlessWordFinder.ts');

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

test('finds exact reverse-word spellings in all eight directions', () => {
  const directions = [
    { start: { row: 0, col: 0 }, step: { row: 0, col: 1 } },
    { start: { row: 0, col: 0 }, step: { row: 1, col: 0 } },
    { start: { row: 0, col: 0 }, step: { row: 1, col: 1 } },
    { start: { row: 0, col: 3 }, step: { row: 1, col: -1 } },
  ];

  for (const { start, step } of directions) {
    const grid = Array.from({ length: 4 }, () => Array(4).fill('X'));
    const stopCells = [...'STOP'].map((letter, index) => {
      const cell = {
        row: start.row + step.row * index,
        col: start.col + step.col * index,
      };
      grid[cell.row][cell.col] = letter;
      return cell;
    });

    const result = wordsIn(grid, new Set(['STOP', 'POTS']));
    const stop = result.find(item =>
      item.word === 'STOP' &&
      item.cells.every((cell, index) =>
        cell.row === stopCells[index].row && cell.col === stopCells[index].col
      )
    );
    const potsCells = [...stopCells].reverse();
    const pots = result.find(item =>
      item.word === 'POTS' &&
      item.cells.every((cell, index) =>
        cell.row === potsCells[index].row && cell.col === potsCells[index].col
      )
    );

    assert.ok(stop, 'forward spelling should retain its exact cell sequence');
    assert.ok(pots, 'reverse spelling should retain its exact cell sequence');
  }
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
