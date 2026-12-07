const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const ROOT = path.resolve(__dirname, '..');
const load = require('./loadTsModule.cjs')(ROOT);
const payload = require('../data/endless/dictionary.json');
const report = require('../docs/endless-dictionary/generation-report.json');
const { generate, excluded } =
  require('../scripts/generate-endless-dictionary.cjs');
const {
  ENDLESS_DICTIONARY: dictionary,
  ENDLESS_DICTIONARY_INDEX: index,
  ENDLESS_DICTIONARY_NOTICES: notices,
} = load('game/endlessDictionary.ts');
const { getEndlessDictionaryIndex } = load('game/endlessDictionaryIndex.ts');
const { EndlessSession } = load('game/endlessSession.ts');
const { findEndlessWords } = load('game/endlessWordFinder.ts');
const { generateEndlessReplacement } =
  load('game/endlessReplacementGenerator.ts');
const { generateEndlessInitialBoard } = load('game/endlessInitialBoard.ts');
const { generateEndlessShuffleBoard } = load('game/endlessShuffle.ts');

for (const [kind, words] of Object.entries({
  common: ['THE', 'ABOUT', 'PEOPLE', 'CHILDREN', 'HOUSE', 'COMMON', 'QUEEN',
    'SPICY', 'SPICIER', 'SPICIEST', 'SPICING'],
  plurals: ['CATS', 'DOGS', 'HOUSES', 'CITIES', 'WOLVES', 'MICE'],
  past: ['WALKED', 'PLAYED', 'STOPPED', 'WROTE', 'WENT', 'HELPED'],
  participles: ['WALKING', 'RUNNING', 'MAKING', 'WRITING', 'HELPING'],
  conjugations: ['RUNS', 'GOES', 'DOES', 'HAS', 'WAS', 'WERE'],
  comparison: ['HAPPIER', 'HAPPIEST', 'BETTER', 'BEST', 'LARGER', 'LARGEST'],
  spellings: ['COLOR', 'COLOUR', 'CENTER', 'CENTRE', 'FAVOR', 'FAVOUR',
    'HONOR', 'HONOUR', 'TRAVELED', 'LABOUR', 'LABOR'],
  uncommon: ['AXOLOTL', 'ZEPHYR', 'OROTUND', 'TESSERA', 'QUIXOTIC', 'QUAGMIRE'],
})) {
  test(`production vocabulary includes ${kind}`, () => {
    for (const word of words) assert.ok(dictionary.has(word), word);
  });
}

test('production data is sorted, unique, ASCII-only, and strictly 3–8 letters', () => {
  const words = payload.words.split('\n');
  assert.equal(words.length, report.finalCount);
  assert.equal(new Set(words).size, words.length);
  assert.deepEqual(words, [...words].sort());
  assert.ok(words.every(word => /^[A-Z]{3,8}$/.test(word)));
  assert.equal(
    createHash('sha256').update(payload.words).digest('hex'),
    report.wordsSha256,
  );
  assert.ok(words.length > 35_000 && words.length < 55_000);
  for (const word of ['AT', 'I', 'ADVENTURE', 'ICE-CREAM', 'NEW YORK',
    "CAN'T", 'CAFÉ', 'QZXJK']) assert.equal(dictionary.has(word), false, word);
});

test('proper-only names, abbreviations and unsuitable vocabulary are excluded', () => {
  for (const word of ['ALICE', 'LONDON', 'PARIS', 'JAMES', 'MARY', 'FRANCE',
    'AMERICA', 'ENGLAND', 'NASA', 'NATO', 'OCTOBER', 'FBI',
    'FUCK', 'SHIT', 'FAG', 'FAGS', 'FAGGED', 'NIGGER', 'NIGGERS',
    'PORN', 'DILDO', 'RAPIST', 'ASSHOLE']) {
    assert.equal(dictionary.has(word), false, word);
  }
  // Legitimate English homonyms are not rejected for also being given names.
  for (const word of ['ROSE', 'MARK', 'WILL', 'BILL', 'MAY']) {
    assert.ok(dictionary.has(word), word);
  }
});

test('generation filters original case and punctuation before uppercasing', () => {
  const levels = new Map([
    ['cat', 10], ['cats', 10], ['walked', 10], ['walking', 10],
    ['London', 10], ['NASA', 10], ['ice-cream', 10], ['new york', 10],
    ['at', 10], ['adventure', 10], ['explicit', 10],
  ]);
  const { words } = generate({
    levels, taboo: new Set(['explicit']),
    enable: ['cat', 'cat', 'cats', 'walking'],
    wordnet: new Set(['cat', 'London', 'NASA']),
    DAILY_WORDS: ['CAT'], BONUS_WORDS: new Set(['CAT']),
  });
  assert.deepEqual(words, ['CAT', 'CATS', 'WALKED', 'WALKING']);
  assert.equal(excluded('fags', new Set()), true);
});

test('Daily and Bonus source files have not changed', () => {
  for (const { file, sha256 } of report.localSources) {
    const bytes = fs.readFileSync(path.join(ROOT, file));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256);
  }
  // Original audit fingerprints, independent of the generated report.
  assert.equal(
    createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'data/dailyWords.ts'))).digest('hex'),
    'b2eee9c537459148532920df7f348a15d61d8fb1dd73a7c768f134062f2fd980',
  );
  assert.equal(
    createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'data/bonusWords.ts'))).digest('hex'),
    '41e52b120daa672b45c8d7177b86cf0bec4f5c10e41848ee62443c68a4ac0d87',
  );
});

test('all upstream license notices are bundled with the runtime words', () => {
  assert.equal(notices, payload.notices);
  for (const expected of [
    'Copyright 2000-2018 by Kevin Atkinson',
    'WordNet 3.0 Copyright 2006 by Princeton University',
    'Public Domain', 'Alan Beale', 'M. Cooper',
    'Copyright 1993, Geoff Kuenning',
  ]) assert.ok(notices.includes(expected), expected);
});

test('source contributions reconcile exactly with final deduplicated count', () => {
  assert.equal(
    report.breakdown.reduce((sum, source) => sum + source.newlyContributed, 0),
    dictionary.size,
  );
  for (const source of report.breakdown) {
    assert.equal(source.entries,
      source.invalidCaseOrCharacters + source.outsideLength +
      source.notCorroborated + source.unsuitable + source.acceptedOccurrences);
  }
});

test('normalization is reused by initial generation, discovery and shuffle', () => {
  assert.equal(getEndlessDictionaryIndex(dictionary), index);
  const initial = generateEndlessInitialBoard(dictionary, { random: random(182) });
  assert.ok(findEndlessWords(initial.grid, dictionary).length);
  const shuffled = generateEndlessShuffleBoard(dictionary, {
    random: random(183), currentGrid: initial.grid, recentWords: new Set(['CATS']),
  });
  assert.ok(shuffled.availableWordCount >= 8);
  assert.equal(getEndlessDictionaryIndex(dictionary), index);
  assert.equal(getEndlessDictionaryIndex(index.words), index);
});

test('production hints, selection and replacement agree on reverse pairs', async () => {
  const grid = Array.from({ length: 8 }, () => Array(8).fill('X'));
  [...'STOP'].forEach((letter, col) => { grid[0][col] = letter; });
  const cells = [...'STOP'].map((_, col) => ({ row: 0, col }));
  for (const [word, selection] of [['STOP', cells], ['POTS', [...cells].reverse()]]) {
    assert.ok(dictionary.has(word));
    const found = findEndlessWords(grid, dictionary);
    assert.deepEqual(found.find(item => item.word === word).cells, selection);
    const session = new EndlessSession(grid, 0);
    const hint = session.findHint(dictionary, () => 0);
    assert.ok(dictionary.has(hint.word));
    assert.equal(hint.cells.map(({ row, col }) => grid[row][col]).join(''), hint.word);
    const result = await session.submitSelection(
      selection, dictionary, async (board, cleared, words, recentWords) => {
        assert.equal(words, dictionary);
        const replacement = generateEndlessReplacement(
          board, cleared, words, { random: random(184), recentWords },
        );
        assert.ok(replacement.hasAvailableWords);
        assert.ok(findEndlessWords(replacement.grid, dictionary).length);
        for (let row = 1; row < 8; row += 1) {
          assert.deepEqual(replacement.grid[row], grid[row]);
        }
        return replacement;
      },
    );
    assert.equal(result.status, 'accepted');
    assert.equal(result.word, word);
    assert.equal(session.stats.wordsDiscovered, 1);
  }
});

function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
