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

const { DAILY_WORDS } = load('data/dailyWords.ts');
const { generateEndlessInitialBoard } = load('game/endlessInitialBoard.ts');
const { generateEndlessShuffleBoard } = load('game/endlessShuffle.ts');
const { findEndlessWords } = load('game/endlessWordFinder.ts');

const DICTIONARY = new Set(
  DAILY_WORDS.map(word => word.trim().toUpperCase())
    .filter(word => /^[A-Z]{3,8}$/.test(word)),
);

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function createRecentWords(offset) {
  return new Set([...DICTIONARY].slice(offset, offset + 20));
}

test('shuffle builds a different complete board with many fresh words spread across all directions', () => {
  const random = seededRandom(20261207);
  const initial = generateEndlessInitialBoard(DICTIONARY, {
    size: 8,
    targetWords: 8,
    maxAttempts: 1,
    random,
  });
  const result = generateEndlessShuffleBoard(DICTIONARY, {
    currentGrid: initial.grid,
    recentWords: createRecentWords(0),
    random,
  });

  assert.equal(result.grid.length, 8);
  assert.ok(result.grid.every(row => row.length === 8 && row.every(letter => /^[A-Z]$/.test(letter))));
  assert.notDeepEqual(result.grid, initial.grid);
  assert.ok(result.availableWordCount >= 8);
  assert.ok(result.freshWordCount >= 8);
  assert.equal(result.directionCount, 4);
  assert.ok(result.lineCount >= 6);
  assert.ok(result.maxLineShare <= 0.5);

  const found = findEndlessWords(result.grid, DICTIONARY);
  assert.ok(new Set(found.map(({ word }) => word)).size >= 8);
});

test('shuffle avoids recent words when a fresh varied board is available', () => {
  const recentWords = createRecentWords(40);
  const result = generateEndlessShuffleBoard(DICTIONARY, {
    recentWords,
    random: seededRandom(8008),
  });
  assert.ok(result.freshWordCount >= 8);
  assert.equal(result.recentWordCount, 0);
});

test('shuffle rejects a dictionary too small to create a playable board', () => {
  assert.throws(
    () => generateEndlessShuffleBoard(new Set(['CAT', 'DOG', 'BIRD'])),
    /at least eight valid words/,
  );
});
