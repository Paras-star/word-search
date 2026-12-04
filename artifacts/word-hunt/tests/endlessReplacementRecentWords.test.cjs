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

const { generateEndlessReplacement } = loadModule(
  "game/endlessReplacementGenerator.ts",
);

function seededRandom(seed) {
  let value = seed >>> 0;

  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

test("avoids a recent generated word when a non-recent alternative exists", () => {
  const grid = [
    ["C", "A", "T"],
    ["X", "X", "X"],
    ["X", "X", "X"],
  ];

  const dictionary = new Set(["CAT", "COT", "CUT"]);

  const result = generateEndlessReplacement(
    grid,
    [{ row: 0, col: 1 }],
    dictionary,
    {
      recentWords: new Set(["CAT", "COT"]),
      random: seededRandom(10),
    },
  );

  assert.equal(result.generatedWord, "CUT");
  assert.equal(result.strategy, "connected");
});

test("normalises recent words to uppercase", () => {
  const grid = [
    ["C", "A", "T"],
    ["X", "X", "X"],
    ["X", "X", "X"],
  ];

  const dictionary = new Set(["CAT", "COT", "CUT"]);

  const result = generateEndlessReplacement(
    grid,
    [{ row: 0, col: 1 }],
    dictionary,
    {
      recentWords: new Set(["cat", "cot"]),
      random: seededRandom(10),
    },
  );

  assert.equal(result.generatedWord, "CUT");
});

test("preserves the original grid when evaluating replacements", () => {
  const grid = [
    ["C", "A", "T"],
    ["X", "X", "X"],
    ["X", "X", "X"],
  ];

  const original = grid.map((row) => [...row]);

  generateEndlessReplacement(
    grid,
    [{ row: 0, col: 1 }],
    new Set(["CAT", "COT", "CUT"]),
    {
      recentWords: new Set(["CAT"]),
      random: seededRandom(12),
    },
  );

  assert.deepEqual(grid, original);
});

test("returns a complete valid grid after replacement", () => {
  const grid = [
    ["C", "A", "T"],
    ["X", "X", "X"],
    ["X", "X", "X"],
  ];

  const result = generateEndlessReplacement(
    grid,
    [{ row: 0, col: 1 }],
    new Set(["CAT", "COT", "CUT"]),
    {
      recentWords: new Set(["CAT"]),
      random: seededRandom(20),
    },
  );

  assert.equal(result.grid.length, 3);
  assert.ok(result.grid.every((row) => row.length === 3));
  assert.ok(
    result.grid.every((row) =>
      row.every((letter) => /^[A-Z]$/.test(letter)),
    ),
  );
});

test("keeps the existing result structure", () => {
  const grid = [
    ["C", "A", "T"],
    ["X", "X", "X"],
    ["X", "X", "X"],
  ];

  const result = generateEndlessReplacement(
    grid,
    [{ row: 0, col: 1 }],
    new Set(["CAT", "COT", "CUT"]),
    {
      recentWords: new Set(["CAT"]),
      random: seededRandom(30),
    },
  );

  assert.equal(typeof result.availableWordCount, "number");
  assert.equal(typeof result.hasAvailableWords, "boolean");
  assert.equal(typeof result.attempts, "number");
  assert.ok(Array.isArray(result.generatedCells));
  assert.ok(["connected", "partial", "fresh", "random"].includes(
    result.strategy,
  ));
});

test("continues to work without recentWords supplied", () => {
  const grid = [
    ["C", "A", "T"],
    ["X", "X", "X"],
    ["X", "X", "X"],
  ];

  const result = generateEndlessReplacement(
    grid,
    [{ row: 0, col: 1 }],
    new Set(["CAT", "COT", "CUT"]),
    { random: seededRandom(40) },
  );

  assert.ok(result.generatedWord);
  assert.ok(result.availableWordCount >= 1);
});

test("respects the configured attempt limit", () => {
  const grid = [
    ["C", "A", "T"],
    ["X", "X", "X"],
    ["X", "X", "X"],
  ];

  const result = generateEndlessReplacement(
    grid,
    [{ row: 0, col: 1 }],
    new Set(["CAT", "COT", "CUT"]),
    {
      maxAttempts: 5,
      random: seededRandom(50),
    },
  );

  assert.equal(result.attempts, 5);
});
