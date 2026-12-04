const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function loadModule(relativePath) {
  const fullPath = path.resolve(__dirname, "..", relativePath);
  const source = fs.readFileSync(fullPath, "utf8");

  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  }).outputText;

  const module = { exports: {} };
  const loader = new Function("require", "module", "exports", compiled);

  loader(require, module, module.exports);
  return module.exports;
}

const { generateEndlessInitialBoard } = loadModule(
  "game/endlessInitialBoard.ts",
);

const WORDS = new Set([
  "HOUSE",
  "WATER",
  "APPLE",
  "TIGER",
  "PLANT",
  "CHAIR",
  "BREAD",
  "MUSIC",
  "TRAIN",
  "CLOUD",
  "STONE",
  "LIGHT",
  "GARDEN",
  "ORANGE",
  "MARKET",
  "FRIEND",
  "SCHOOL",
  "WINDOW",
  "COUNTRY",
  "PICTURE",
]);

function seededRandom(seed) {
  let value = seed >>> 0;

  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

test("generates a square board of the requested size", () => {
  const result = generateEndlessInitialBoard(WORDS, {
    size: 8,
    random: seededRandom(1),
  });

  assert.equal(result.grid.length, 8);
  assert.ok(result.grid.every((row) => row.length === 8));
  assert.ok(result.grid.every((row) =>
    row.every((letter) => /^[A-Z]$/.test(letter)),
  ));
});

test("places words from the supplied dictionary", () => {
  const result = generateEndlessInitialBoard(WORDS, {
    size: 8,
    targetWords: 6,
    random: seededRandom(2),
  });

  assert.ok(result.placedWords.length > 0);
  assert.ok(result.placedWords.every((word) => WORDS.has(word)));
});

test("returns a board with at least one discoverable dictionary word", () => {
  const result = generateEndlessInitialBoard(WORDS, {
    size: 8,
    targetWords: 6,
    maxAttempts: 30,
    random: seededRandom(3),
  });

  assert.ok(result.availableWordCount >= 1);
});

test("does not mutate the supplied dictionary", () => {
  const dictionary = new Set(WORDS);
  const original = [...dictionary];

  generateEndlessInitialBoard(dictionary, {
    random: seededRandom(4),
  });

  assert.deepEqual([...dictionary], original);
});

test("produces identical output for the same random sequence", () => {
  const first = generateEndlessInitialBoard(WORDS, {
    size: 8,
    targetWords: 6,
    maxAttempts: 10,
    random: seededRandom(12345),
  });

  const second = generateEndlessInitialBoard(WORDS, {
    size: 8,
    targetWords: 6,
    maxAttempts: 10,
    random: seededRandom(12345),
  });

  assert.deepEqual(first, second);
});

test("rejects a dictionary without valid words", () => {
  assert.throws(
    () => generateEndlessInitialBoard(new Set(["", "12", "AB"])),
    /at least one valid word/i,
  );
});

test("respects the maximum attempt limit when no early success occurs", () => {
  const result = generateEndlessInitialBoard(new Set(["CAT"]), {
    size: 3,
    targetWords: 99,
    maxAttempts: 4,
    maxWordLength: 3,
    random: seededRandom(8),
  });

  assert.equal(result.attempts, 4);
  assert.ok(result.availableWordCount >= 1);
});

test("rejects invalid board sizes", () => {
  assert.throws(
    () => generateEndlessInitialBoard(WORDS, { size: 2 }),
    /board size/i,
  );
});

test("rejects invalid attempt limits", () => {
  assert.throws(
    () => generateEndlessInitialBoard(WORDS, { maxAttempts: 0 }),
    /maxAttempts/i,
  );
});
