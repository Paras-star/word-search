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
  const daily = {
    parseLocalDateKey,
    dailySeed: key => `word-hunt-daily-v1:${key}`,
  };
  const categories = loadTypeScript('data/categories.ts');
  const onboarding = loadTypeScript('game/onboarding.ts');
  return loadTypeScript('game/puzzleSession.ts', {
    './daily': daily,
    './onboarding': onboarding,
    '@/data/categories': categories,
  });
}

function makeSession(overrides = {}) {
  const api = loadSessionModel();
  const categoryId = 'animals';
  const mode = 'classic';
  const seed = 'seed-1';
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

function makePathSession(word = 'CAT', foundPath) {
  const api = loadSessionModel();
  const categoryId = 'animals';
  const mode = 'classic';
  const seed = `path-test-${word.toLowerCase()}`;
  const size = 5;
  const grid = Array.from({ length: size }, () => Array(size).fill('X'));
  const cells = Array.from({ length: word.length }, (_, index) => ({ row: 0, col: index }));
  cells.forEach((cell, index) => { grid[cell.row][cell.col] = word[index]; });
  const dogCells = [{ row: 1, col: 0 }, { row: 1, col: 1 }, { row: 1, col: 2 }];
  ['D', 'O', 'G'].forEach((letter, index) => { grid[1][index] = letter; });
  const puzzle = {
    id: `${categoryId}-${seed}`,
    categoryId,
    size,
    grid,
    words: [word, 'DOG'],
    placements: {
      [word]: { word, start: cells[0], end: cells[cells.length - 1], cells },
      DOG: { word: 'DOG', start: dogCells[0], end: dogCells[2], cells: dogCells },
    },
  };
  return makeSession({
    route: { key: api.getPuzzleSessionKey({ categoryId, mode, seed }), categoryId, mode, seed },
    puzzle,
    difficulty: size,
    foundWords: [word],
    foundPaths: { [word]: foundPath ?? cells },
    status: 'active',
    completion: undefined,
  });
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
    puzzle: { ...makeSession().puzzle, id: 'animals-time-seed' },
    timeLeftSeconds: 63,
    elapsedSeconds: 0,
  });
  assert.equal(api.validatePuzzleSession(time), true);
  assert.equal(api.parsePuzzleSession(time).session.timeLeftSeconds, 63);

  const date = '2026-12-23';
  const dailyCategoryId = `daily-${date}`;
  const dailySeed = `word-hunt-daily-v1:${date}`;
  const dailyPuzzle = { ...makeSession().puzzle, id: `${dailyCategoryId}-${dailySeed}`, categoryId: dailyCategoryId };
  const daily = makeSession({
    route: { key: api.getPuzzleSessionKey({ categoryId: dailyCategoryId, mode: 'classic', seed: dailySeed, dailyDate: date }), categoryId: dailyCategoryId, mode: 'classic', seed: dailySeed, dailyDate: date },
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

test('puzzle paths must be unique, contiguous, straight, and spell the target in order', () => {
  const api = loadSessionModel();
  assert.equal(api.validatePuzzleSession(makePathSession()), true);

  const repeatedCell = makePathSession('AAA', [
    { row: 0, col: 0 }, { row: 0, col: 0 }, { row: 0, col: 0 },
  ]);
  assert.equal(api.validatePuzzleSession(repeatedCell), false, 'repeated cells are not a selectable word line');

  const bentPath = makePathSession('CAT', [
    { row: 3, col: 0 }, { row: 4, col: 1 }, { row: 3, col: 2 },
  ]);
  bentPath.puzzle.grid[3][0] = 'C';
  bentPath.puzzle.grid[4][1] = 'A';
  bentPath.puzzle.grid[3][2] = 'T';
  assert.equal(api.validatePuzzleSession(bentPath), false, 'a direction change cannot spell a valid path');

  const skippedCells = makePathSession('CAT', [
    { row: 3, col: 0 }, { row: 3, col: 2 }, { row: 3, col: 4 },
  ]);
  skippedCells.puzzle.grid[3][0] = 'C';
  skippedCells.puzzle.grid[3][2] = 'A';
  skippedCells.puzzle.grid[3][4] = 'T';
  assert.equal(api.validatePuzzleSession(skippedCells), false, 'a path cannot jump over cells');

  const unsupportedSlope = makePathSession('CAT', [
    { row: 0, col: 0 }, { row: 2, col: 1 }, { row: 4, col: 2 },
  ]);
  unsupportedSlope.puzzle.grid[2][1] = 'A';
  unsupportedSlope.puzzle.grid[4][2] = 'T';
  assert.equal(api.validatePuzzleSession(unsupportedSlope), false, 'only the game’s eight neighboring directions are allowed');

  const wrongCharacter = makePathSession('CAT', [
    { row: 0, col: 0 }, { row: 1, col: 1 }, { row: 2, col: 2 },
  ]);
  assert.equal(api.validatePuzzleSession(wrongCharacter), false, 'every path cell must contain its target character');

  const badPlacement = makePathSession();
  const placementPath = [{ row: 3, col: 0 }, { row: 4, col: 1 }, { row: 3, col: 2 }];
  badPlacement.puzzle.grid[3][0] = 'C';
  badPlacement.puzzle.grid[4][1] = 'A';
  badPlacement.puzzle.grid[3][2] = 'T';
  badPlacement.puzzle.placements.CAT = {
    word: 'CAT',
    start: placementPath[0],
    end: placementPath[2],
    cells: placementPath,
  };
  assert.equal(api.validatePuzzleSession(badPlacement), false, 'serialized puzzle placements must also be selectable lines');
});

test('route and puzzle identities bind category, mode, seed, onboarding, and Daily date', () => {
  const api = loadSessionModel();
  assert.equal(api.parseGameRoute({ categoryId: 'not-a-category', mode: 'classic' }).status, 'invalid');
  assert.equal(api.parseGameRoute({ categoryId: 'animals', mode: 'unexpected' }).status, 'invalid');
  assert.equal(api.parseGameRoute({ dailyDate: '2026-02-30' }).status, 'invalid');
  assert.equal(api.parseGameRoute({ dailyDate: '2026-12-23', categoryId: 'daily-2026-12-22' }).status, 'invalid');
  assert.equal(api.parseGameRoute({ dailyDate: '2026-12-23', seed: 'other-seed' }).status, 'invalid');
  assert.equal(api.parseGameRoute({ onboardingStep: '0', seed: 'other-seed' }).status, 'invalid');

  const daily = api.parseGameRoute({ dailyDate: '2026-12-23' });
  assert.equal(daily.status, 'valid');
  assert.equal(daily.route.seed, 'word-hunt-daily-v1:2026-12-23');
  const classic = api.parseGameRoute({ categoryId: 'animals', mode: 'classic', seed: 'route-seed' });
  const time = api.parseGameRoute({ categoryId: 'animals', mode: 'time', seed: 'route-seed' });
  assert.equal(classic.status, 'valid');
  assert.equal(time.status, 'valid');
  assert.notEqual(classic.route.key, time.route.key);

  const base = makeSession();
  assert.equal(api.validatePuzzleSession({ ...base, puzzle: { ...base.puzzle, id: 'animals-other-seed' } }), false);
  const mismatchedSeed = { ...base, route: { ...base.route, seed: 'other-seed' } };
  mismatchedSeed.route.key = api.getPuzzleSessionKey(mismatchedSeed.route);
  assert.equal(api.validatePuzzleSession(mismatchedSeed), false);

  const mismatchedDaily = makeSession({
    route: {
      key: api.getPuzzleSessionKey({ dailyDate: '2026-12-23' }),
      categoryId: 'daily-2026-12-23',
      mode: 'classic',
      seed: 'word-hunt-daily-v1:2026-12-22',
      dailyDate: '2026-12-23',
    },
    puzzle: {
      ...makeSession().puzzle,
      id: 'daily-2026-12-23-word-hunt-daily-v1:2026-12-22',
      categoryId: 'daily-2026-12-23',
    },
  });
  assert.equal(api.validatePuzzleSession(mismatchedDaily), false);
});

test('Classic elapsed time pauses in background, resumes from storage, and bounds completion time', () => {
  const api = loadSessionModel();
  const backgrounded = api.advanceActiveElapsedSeconds(41, false);
  assert.equal(backgrounded, 41);
  const resumedSession = makeSession({ elapsedSeconds: backgrounded });
  assert.equal(api.validatePuzzleSession(resumedSession), true);
  const resumedElapsed = api.parsePuzzleSession(JSON.parse(JSON.stringify(resumedSession))).session.elapsedSeconds;
  const afterOneActiveSecond = api.advanceActiveElapsedSeconds(resumedElapsed, true);
  assert.equal(afterOneActiveSecond, 42);
  assert.equal(api.getPuzzleCompletionTime('classic', afterOneActiveSecond, 120), 42);
  assert.equal(api.getPuzzleCompletionTime('classic', 9_000_000, 120), api.MAX_ACTIVE_ELAPSED_SECONDS);
  assert.equal(api.advanceActiveElapsedSeconds(api.MAX_ACTIVE_ELAPSED_SECONDS, true), api.MAX_ACTIVE_ELAPSED_SECONDS);
  assert.equal(api.getPuzzleCompletionTime('time', 9_000_000, 63), 57, 'Time Mode remains countdown-based');
});

test('an AppState transition immediately after gameplay updates persists the authoritative snapshot', async () => {
  const { api, values, model } = loadStorage();
  const initial = makeSession();
  const controller = model.createPuzzleSessionSnapshotController(initial);
  const completed = {
    ...initial,
    status: 'completing',
    foundWords: ['CAT', 'DOG'],
    foundPaths: {
      CAT: initial.foundPaths.CAT,
      DOG: initial.puzzle.placements.DOG.cells,
    },
    score: initial.score + 10,
    elapsedSeconds: 10,
    completion: { stage: 0, finalScore: initial.score + 10, finalTime: 10 },
  };
  controller.update(completed, 3000);
  const appStateChange = async state => {
    if (state !== 'active') await controller.persist(api.savePuzzleSession);
  };
  await appStateChange('inactive');

  const loaded = await api.loadPuzzleSession();
  assert.equal(loaded.status, 'available');
  assert.equal(loaded.session.status, 'completing');
  assert.deepEqual(loaded.session.foundWords, ['CAT', 'DOG']);
  assert.equal(loaded.session.score, initial.score + 10);
  assert.equal(loaded.session.elapsedSeconds, 10);
  assert.equal(loaded.session.completion.finalTime, 10);
  assert.equal(JSON.parse(values.get(STORAGE_KEY)).updatedAtMs, 3000);
});

test('new game entry waits for the matching route load and never replaces an existing save', async () => {
  const api = loadSessionModel();
  const { api: storage, values } = loadStorage();
  const saved = makeSession();
  await storage.savePuzzleSession(saved);
  const rawBefore = values.get(STORAGE_KEY);
  const requestedKey = saved.route.key;

  assert.equal(api.canStartNewPuzzle(false, requestedKey, requestedKey, 'none'), false, 'invalid routes cannot mount a new session');
  assert.equal(api.canStartNewPuzzle(true, 'stale-route', requestedKey, 'none'), false, 'old hydration results cannot start a different route');
  assert.equal(api.canStartNewPuzzle(true, requestedKey, requestedKey, 'available'), false, 'an existing session requires an explicit choice');
  assert.equal(values.get(STORAGE_KEY), rawBefore, 'route gating leaves the saved record untouched');

  const source = fs.readFileSync(path.join(root, 'app/game.tsx'), 'utf8');
  const routeLoadGuard = source.indexOf('if (!routeIsLoadable) return');
  const storageRead = source.indexOf('void loadPuzzleSession().then(result =>');
  assert.ok(routeLoadGuard >= 0 && routeLoadGuard < storageRead, 'invalid route paths return before loading a new session');
  assert.match(source, /canStartNewPuzzle\(true, loaded\.key, requestedKey, loaded\.result\.status\)/);
  assert.match(source, /if \(active\) setLoaded\(\{ key: requestedKey, result \}\)/, 'stale route loads are ignored after cleanup');
  assert.match(source, /if \(!sessionWritesEnabled\.current \|\| !routeIsPlayableRef\.current\) return/);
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
  assert.match(source, /await sessionSnapshotController\.current!\.persist\(savePuzzleSession\);[\s\S]*?action\?\.\(\);/);
  assert.match(source, /navigation\.dispatch\(event\.data\.action\)/);
  assert.match(source, /pendingExitAction\.current = null;[\s\S]*?setExitPromptVisible\(false\)/);
  assert.match(source, /sessionSnapshotController\.current!\.persist\(savePuzzleSession\)/);
  assert.match(source, /appIsActiveRef\.current = state === 'active';\s*if \(state !== 'active'\) void persistCurrentSession\(\)/);
  assert.match(source, /timeLeftSeconds: timeLeft/);
  assert.match(source, /await clearSessionAndNavigate\(\(\) => router\.replace\(\{\s*pathname: '\/reward'/);
  assert.match(layout, /<Stack\.Screen name="game" options=\{\{ gestureEnabled: false \}\} \/>/);
  assert.match(source, /finalTime: getPuzzleCompletionTime\(mode, elapsed, timeLeft\)/);
  assert.match(source, /advanceActiveElapsedSeconds\(/);
  assert.match(source, /if \(!routeIsPlayableRef\.current \|\| !appIsActiveRef\.current\s*\|\| completionStarted\.current \|\| adPaused\.current\) return/);
});
