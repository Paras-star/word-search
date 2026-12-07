const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const loadModule = require('./loadTsModule.cjs')(root);
const {
  getEndlessDictionaryIndex,
} = loadModule('game/endlessDictionaryIndex.ts');

test('normalizes words once and groups them by length', () => {
  const dictionary = new Set([
    ' cat ',
    'CAT',
    'car',
    'BAT',
    'TOOL',
    'BAD-WORD',
    'A',
    '123',
  ]);
  const index = getEndlessDictionaryIndex(dictionary);

  assert.deepEqual(index.words, ['CAT', 'CAR', 'BAT', 'TOOL']);
  assert.deepEqual(index.wordsByLength.get(3), ['CAT', 'CAR', 'BAT']);
  assert.deepEqual(index.wordsByLength.get(4), ['TOOL']);
  assert.equal(index.wordsSet.has('CAT'), true);
  assert.equal(index.wordsSet.has('BAD-WORD'), false);
});

test('returns exact matches for multiple positional constraints', () => {
  const index = getEndlessDictionaryIndex(
    new Set(['CAT', 'CAR', 'COT', 'CUT', 'BAT', 'BOT', 'TOOL']),
  );

  const matches = [];
  index.forEachMatch(
    3,
    [
      { index: 0, letter: 'C' },
      { index: 2, letter: 'T' },
    ],
    word => matches.push(word),
  );

  assert.deepEqual(matches.sort(), ['CAT', 'COT', 'CUT']);
});

test('returns no matches when a constraint cannot match a word', () => {
  const index = getEndlessDictionaryIndex(new Set(['CAT', 'CAR']));
  const matches = [];

  index.forEachMatch(
    3,
    [{ index: 1, letter: 'X' }],
    word => matches.push(word),
  );

  assert.deepEqual(matches, []);
});

test('reuses the same index for an unchanged dictionary and limit', () => {
  const dictionary = new Set(['CAT', 'CATS']);

  assert.equal(
    getEndlessDictionaryIndex(dictionary),
    getEndlessDictionaryIndex(dictionary),
  );
  assert.notEqual(
    getEndlessDictionaryIndex(dictionary, 3),
    getEndlessDictionaryIndex(dictionary, 4),
  );
});

test('indexed results agree with a direct scan for varied patterns', () => {
  const words = [
    'CAT', 'CAR', 'COT', 'CUT', 'BAT', 'BOT',
    'CART', 'CATS', 'COAT', 'BOOT', 'BOLT',
  ];
  const index = getEndlessDictionaryIndex(new Set(words));
  const patterns = [
    { length: 3, constraints: [{ index: 0, letter: 'C' }] },
    {
      length: 3,
      constraints: [
        { index: 0, letter: 'C' },
        { index: 2, letter: 'T' },
      ],
    },
    {
      length: 4,
      constraints: [
        { index: 1, letter: 'O' },
        { index: 3, letter: 'T' },
      ],
    },
  ];

  for (const { length, constraints } of patterns) {
    const actual = [];
    index.forEachMatch(length, constraints, word => actual.push(word));
    const expected = words.filter(word =>
      word.length === length &&
      constraints.every(({ index: position, letter }) =>
        word[position] === letter
      )
    );

    assert.deepEqual(actual.sort(), expected.sort());
  }
});
