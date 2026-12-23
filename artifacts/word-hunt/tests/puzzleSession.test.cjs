const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const STORAGE_KEY = '@word-hunt/puzzle-session-v1';

function loadTypeScript(relativePath, mocks = {}) {
  const source = fs.readFileSync(path.join(root, relativePath), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', compiled)(name => {
    if (name in mocks) return mocks[name];
    throw new Error(`Unexpected runtime import: ${name}`);
  }, module, module.exports);
  return module.exports;
}

function parseLocalDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date : null;
}

function loadSessionModel() {
  const daily = { parseLocalDateKey };
  const categories = loadTypeScript('data/categories.ts');
  return loadTypeScript('game/puzzleSession.ts', {
    './daily': daily,
    '@/data/categories': categories,
  });
}

function makeSession(overrides = {}) {
  const api = loadSessionModel();
  const categoryId = 'animals';
  const mode = 'classic';
  const seed = 'animals-seed-1';
  const puzzle = {
    id: 'animals-seed-1',
    categoryId,
    size: 3,
    grid: [
      ['C', 'A', 'T'],
      ['D', 'O', 'G'],
      ['P', 'I', 'G'],
    ],
    words: ['CAT', 'DOG'],
    placements: {
      CAT: { word: 'CAT', start: { row: 0, col: 0 }, end: { row: 0, col: 2 }, cells: [{ row: 0, col: 0 }, { row: 0, col: 1 }, { row: 0, col: 2 }] },
      DOG: { word: 'DOG', start: { row: 1, col: 0 }, end: { row: 1, col: 2 }, cells: [{ row: 1, col: 0 }, { row: 1, col: 1 }, { row: 1, col: 2 }] },
    },
  };
  return {
    version: api.PUZZLE_SESSION_VERSION,
    status: 'active',
    route: { key: api.getPuzzleSessionKey({ categoryId, mode, seed }), categoryId, mode, seed },
    puzzle,
    difficulty: puzzle.size,
    score: 25,
    elapsedSeconds: 9,
    timeLeftSeconds: 120,
    hints: 2,
    foundWords: ['CAT'],
    bonusWords: ['RAT'],
    foundPaths: { CAT: [{ row: 0, col: 0 }, { row: 0, col: 1 }, { row: 0, col: 2 }] },
    startedAtMs: 1000,
    analyticsStartedAtMs: 1000,
    updatedAtMs: 2000,
    ...overrides,
  };
}

function loadStorage(values = new Map()) {
  const model = loadSessionModel();
  const storage = {
    getItem: async key => values.get(key) ?? null,
    setItem: async (key, value) => { values.set(key, value); },
    removeItem: async key => { values.delete(key); },
  };
  const api = loadTypeScript('services/puzzleSessionStorage.ts', {
    '@react-native-async-storage/async-storage': { __esModule: true, default: storage },
    '@/game/puzzleSession': model,
  });
  return { api, values, model };
}

test('validated session retains the exact puzzle, progress, hints, and classic timer state', () => {
  const { validatePuzzleSession, parsePuzzleSession } = loadSessionModel();
  const session = makeSession();
  assert.equal(validatePuzzleSession(session), true);
  assert.deepEqual(parsePuzzleSession(JSON.parse(JSON.stringify(session))), {
    status: 'available',
    session,
  });
});

test('every existing category, onboarding step, and Daily puzzle fits the validated session format', () => {
  const api = loadSessionModel();
  const { generatePuzzle } = loadTypeScript('game/puzzle.ts');
  const categories = loadTypeScript('data/categories.ts').CATEGORIES;
  for (const category of categories) {
    const seed = `session-check:${category.id}`;
    const puzzle = generatePuzzle(category, seed);
    const session = makeSession({
      route: { key: api.getPuzzleSessionKey({ categoryId: category.id, mode: 'classic', seed }), categoryId: category.id, mode: 'classic', seed },
      puzzle,
      difficulty: puzzle.size,
      score: 0,
      foundWords: [],
      bonusWords: [],
      foundPaths: {},
    });
    assert.equal(api.validatePuzzleSession(session), true, category.id);
  }

  const onboardingSteps = loadTypeScript('game/onboarding.ts').ONBOARDING_STEPS;
  onboardingSteps.forEach((step, index) => {
    const category = { id: `onboarding-${index}`, name: step.label, emoji: '', words: step.words };
    const puzzle = generatePuzzle(category, step.seed, step.options);
    const session = makeSession({
      route: { key: api.getPuzzleSessionKey({ onboardingStep: index }), categoryId: `onboarding-${index}`, mode: 'classic', seed: step.seed, onboardingStep: index },
      puzzle,
      difficulty: puzzle.size,
      score: 0,
      foundWords: [],
      bonusWords: [],
      foundPaths: {},
    });
    assert.equal(api.validatePuzzleSession(session), true, `onboarding step ${index}`);
  });

  const dailyWords = loadTypeScript('data/dailyWords.ts');
  const dailyApi = loadTypeScript('game/daily.ts', {
    '@/data/dailyWords': dailyWords,
  });
  const date = '2026-12-23';
  const dailyCategory = dailyApi.dailyCategory(date);
  const dailySeed = dailyApi.dailySeed(date);
  const dailyPuzzle = generatePuzzle(dailyCategory, dailySeed);
  const dailySession = makeSession({
    route: { key: api.getPuzzleSessionKey({ dailyDate: date }), categoryId: dailyCategory.id, mode: 'classic', seed: dailySeed, dailyDate: date },
    puzzle: dailyPuzzle,
    difficulty: dailyPuzzle.size,
    score: 0,
    foundWords: [],
    bonusWords: [],
    foundPaths: {},
  });
  assert.equal(api.validatePuzzleSession(dailySession), true, 'Daily session');
});

test('Time and Daily session identities retain their original mode and date', () => {
  const api = loadSessionModel();
  const time = makeSession({
    route: { key: api.getPuzzleSessionKey({ categoryId: 'animals', mode: 'time', seed: 'time-seed' }), categoryId: 'animals', mode: 'time', seed: 'time-seed' },
    puzzle: { ...makeSession().puzzle, id: 'time-seed' },
    timeLeftSeconds: 63,
    elapsedSeconds: 0,
  });
  assert.equal(api.validatePuzzleSession(time), true);
  assert.equal(api.parsePuzzleSession(time).session.timeLeftSeconds, 63);

  const date = '2026-12-23';
  const dailyCategoryId = `daily-${date}`;
  const dailyPuzzle = { ...makeSession().puzzle, id: `daily-${date}`, categoryId: dailyCategoryId };
  const daily = makeSession({
    route: { key: api.getPuzzleSessionKey({ categoryId: dailyCategoryId, mode: 'classic', seed: 'daily-seed', dailyDate: date }), categoryId: dailyCategoryId, mode: 'classic', seed: 'daily-seed', dailyDate: date },
    puzzle: dailyPuzzle,
  });
  assert.equal(api.validatePuzzleSession(daily), true);
  assert.equal(api.parsePuzzleSession(daily).session.route.dailyDate, date);
});

test('completion records require every target word and retain the reward journal stage', () => {
  const api = loadSessionModel();
  const base = makeSession();
  const completed = {
    ...base,
    status: 'completing',
    foundWords: ['CAT', 'DOG'],
    foundPaths: {
      CAT: base.foundPaths.CAT,
      DOG: base.puzzle.placements.DOG.cells,
    },
    completion: { stage: 2, finalScore: 150, finalTime: 34 },
  };
  assert.equal(api.validatePuzzleSession(completed), true);
  assert.equal(api.validatePuzzleSession({ ...completed, foundWords: ['CAT'] }), false);
  assert.equal(api.validatePuzzleSession({ ...base, foundWords: ['CAT', 'DOG'] }), false);
});

test('corrupt, incompatible, and malformed puzzle records are rejected without coercion', () => {
  const api = loadSessionModel();
  const base = makeSession();
  assert.equal(api.parsePuzzleSession({ ...base, version: 9 }).status, 'invalid');
  assert.equal(api.validatePuzzleSession({ ...base, route: { ...base.route, key: 'wrong-route' } }), false);
  assert.equal(api.validatePuzzleSession({ ...base, route: { ...base.route, categoryId: 'removed-category' } }), false);
  assert.equal(api.validatePuzzleSession({ ...base, puzzle: { ...base.puzzle, grid: [['C']] } }), false);
  assert.equal(api.validatePuzzleSession({ ...base, foundPaths: { CAT: [{ row: 9, col: 0 }] } }), false);
  assert.equal(api.parsePuzzleSession(null).status, 'invalid');
});

test('AsyncStorage save restores the same session after a fresh module instance', async () => {
  const values = new Map();
  const firstProcess = loadStorage(values);
  const session = makeSession();
  await firstProcess.api.savePuzzleSession(session);
  assert.equal(values.has(STORAGE_KEY), true);

  const recreatedProcess = loadStorage(values);
  const loaded = await recreatedProcess.api.loadPuzzleSession();
  assert.equal(loaded.status, 'available');
  assert.deepEqual(loaded.session, session);
});

test('corrupt and outdated stored data is reported and left untouched for explicit recovery', async () => {
  for (const raw of ['{broken json', JSON.stringify({ version: 9 })]) {
    const values = new Map([[STORAGE_KEY, raw]]);
    const { api } = loadStorage(values);
    assert.equal((await api.loadPuzzleSession()).status, 'invalid');
    assert.equal(values.get(STORAGE_KEY), raw);
  }
});

test('a queued save cannot resurrect a session after explicit abandonment', async () => {
  const values = new Map();
  const { api } = loadStorage(values);
  const save = api.savePuzzleSession(makeSession());
  const clear = api.clearPuzzleSession();
  await Promise.all([save, clear]);
  assert.equal(values.has(STORAGE_KEY), false);
  assert.equal((await api.loadPuzzleSession()).status, 'none');
});

test('invalid session data cannot be written over a valid saved puzzle', async () => {
  const values = new Map();
  const { api } = loadStorage(values);
  const valid = makeSession();
  await api.savePuzzleSession(valid);
  await assert.rejects(api.savePuzzleSession({ ...valid, score: -1 }), /invalid puzzle session/);
  assert.deepEqual(JSON.parse(values.get(STORAGE_KEY)), valid);
});

test('navigation handlers guard Android Back and save before dispatching a confirmed leave', () => {
  const source = fs.readFileSync(path.join(root, 'app/game.tsx'), 'utf8');
  const layout = fs.readFileSync(path.join(root, 'app/_layout.tsx'), 'utf8');
  assert.match(source, /BackHandler\.addEventListener\('hardwareBackPress'/);
  assert.match(source, /event\.preventDefault\(\)/);
  assert.match(source, /Stay in Puzzle/);
  assert.match(source, /Leave Puzzle/);
  assert.match(source, /await savePuzzleSession\(sessionSnapshotRef\.current\);[\s\S]*?action\?\.\(\);/);
  assert.match(source, /navigation\.dispatch\(event\.data\.action\)/);
  assert.match(source, /pendingExitAction\.current = null;[\s\S]*?setExitPromptVisible\(false\)/);
  assert.match(source, /void savePuzzleSession\(sessionSnapshot\)/);
  assert.match(source, /state !== 'active'\) void persistCurrentSession\(\)/);
  assert.match(source, /timeLeftSeconds: timeLeft/);
  assert.match(source, /await clearSessionAndNavigate\(\(\) => router\.replace\(\{\s*pathname: '\/reward'/);
  assert.match(layout, /<Stack\.Screen name="game" options=\{\{ gestureEnabled: false \}\} \/>/);
});
