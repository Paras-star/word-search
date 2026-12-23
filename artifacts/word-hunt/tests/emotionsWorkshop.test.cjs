const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
function load(file, mocks = {}) {
  const module = { exports: {} };
  const js = ts.transpileModule(read(file), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  new Function('require', 'module', 'exports', js)(name => {
    assert.ok(Object.hasOwn(mocks, name), `Unexpected runtime import: ${name}`);
    return mocks[name];
  }, module, module.exports);
  return module.exports;
}
const { CATEGORIES, getCategory } = load('data/categories.ts');
const { generatePuzzle, lineCells, lettersFor } = load('game/puzzle.ts');
const { isCategoryUnlocked, nextCategoryId } = load('game/progression.ts');
const { scoreFoundWord } = load('game/scoring.ts', { '@/constants/homePalette': { homeColors: {} } });
const expected = {
  emotions: ['COURAGE', 'CURIOSITY', 'PATIENCE', 'HONESTY', 'KINDNESS', 'JEALOUSY', 'WONDER', 'ANXIETY', 'PRIDE', 'EMPATHY', 'RESILIENCE', 'LOYALTY', 'HUMILITY', 'OPTIMISM', 'FEAR', 'GRATITUDE'],
  workshop: ['HAMMER', 'WRENCH', 'SCREWDRIVER', 'PLIERS', 'CHISEL', 'DRILL', 'HACKSAW', 'CLAMP', 'ANVIL', 'SOLDERING', 'SANDPAPER', 'LEVELER', 'RIVET', 'PULLEY', 'VISE', 'TAPEMEASURE'],
  mythology: ['ZEUS', 'ATHENA', 'ODIN', 'THOR', 'LOKI', 'ANUBIS', 'RA', 'HADES', 'MEDUSA', 'PEGASUS', 'PHOENIX', 'CYCLOPS', 'MERMAID', 'CENTAUR', 'DRAGON', 'VALKYRIE'],
  kitchen: ['WHISK', 'LADLE', 'SPATULA', 'COLANDER', 'GRATER', 'PEELER', 'KETTLE', 'TOASTER', 'BLENDER', 'OVEN', 'SKILLET', 'SAUCEPAN', 'TONGS', 'APRON', 'ROLLINGPIN', 'CUTTINGBOARD'],
  transport: ['BICYCLE', 'SCOOTER', 'MOTORCYCLE', 'BUS', 'TRAM', 'SUBWAY', 'HELICOPTER', 'AIRPLANE', 'GLIDER', 'FERRY', 'YACHT', 'CANOE', 'TRACTOR', 'AMBULANCE', 'LOCOMOTIVE', 'RICKSHAW'],
  buildings: ['CASTLE', 'MUSEUM', 'LIBRARY', 'HOSPITAL', 'STADIUM', 'TEMPLE', 'MOSQUE', 'CHURCH', 'PALACE', 'LIGHTHOUSE', 'FACTORY', 'AIRPORT', 'STATION', 'THEATRE', 'MONUMENT', 'AQUARIUM'],
  furniture: ['SOFA', 'ARMCHAIR', 'BOOKSHELF', 'WARDROBE', 'DRESSER', 'NIGHTSTAND', 'OTTOMAN', 'DESK', 'STOOL', 'CABINET', 'CURTAINS', 'RUG', 'MATTRESS', 'HEADBOARD', 'HAMMOCK', 'BEANBAG'],
  travel: ['PASSPORT', 'SUITCASE', 'COMPASS', 'BACKPACK', 'TENT', 'SLEEPINGBAG', 'BINOCULARS', 'TRAIL', 'CAMPSITE', 'MAP', 'HOSTEL', 'ITINERARY', 'HIKING', 'RAFTING', 'CLIMBING', 'EXPEDITION'],
  agriculture: ['BARN', 'SILO', 'PLOUGH', 'HARVESTER', 'IRRIGATION', 'SEEDLING', 'GREENHOUSE', 'ORCHARD', 'PASTURE', 'HAYSTACK', 'SCARECROW', 'COMPOST', 'FERTILIZER', 'TRACTOR', 'MILL', 'APIARY'],
};
const introducedCategoryIds = new Set([
  ...Object.keys(expected), 'weather', 'school', 'insects', 'festivals',
]);
const original = CATEGORIES.filter(category => !introducedCategoryIds.has(category.id));

function screenDeclaration(name, bindings) {
  const ast = ts.createSourceFile('game.tsx', read('app/game.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let declaration;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === name) declaration = node;
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.ok(declaration, `Missing screen declaration ${name}`);
  const js = ts.transpileModule(`const ${declaration.getText(ast)};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  return new Function(...Object.keys(bindings), `${js};return ${name};`)(...Object.values(bindings));
}

test('new categories follow Festivals in exact order with 16 exact, unique targets each', () => {
  assert.equal(CATEGORIES.length, 29);
  assert.equal(new Set(CATEGORIES.map(category => category.id)).size, 29);
  assert.deepEqual(CATEGORIES.slice(-14).map(category => category.id),
    ['human-anatomy', 'emotions', 'workshop', 'mythology', 'kitchen', 'transport',
      'buildings', 'weather', 'school', 'insects', 'festivals', 'furniture', 'travel', 'agriculture']);
  assert.equal(getCategory('food').emoji, '🥗');
  assert.equal(getCategory('emotions').name, 'Emotions');
  assert.equal(getCategory('workshop').name, 'Workshop');
  assert.deepEqual(['mythology', 'kitchen', 'transport'].map(id => {
    const category = getCategory(id);
    return [category.name, category.emoji];
  }), [['Mythology', '🐉'], ['Kitchen', '🍴'], ['Transport', '✈️']]);
  assert.deepEqual([getCategory('buildings').name, getCategory('buildings').emoji], ['Buildings', '🏢']);
  const oldWords = new Set(original.flatMap(category => category.words));
  const allNew = Object.values(expected).flat();
  assert.equal(new Set(allNew).size, 143);
  for (const [id, words] of Object.entries(expected)) {
    assert.equal(getCategory(id).words.length, 16);
    assert.deepEqual(getCategory(id).words, words);
    assert.equal(new Set(words).size, 16);
    assert.ok(words.every(word => word.length <= 12));
    assert.ok(words.every(word => !oldWords.has(word)));
  }
  assert.deepEqual(CATEGORIES.slice(-3).map(({ id, name, emoji }) => [id, name, emoji]), [
    ['furniture', 'Furniture', '🛋️'], ['travel', 'Travel', '🧳'], ['agriculture', 'Agriculture', '🚜'],
  ]);
  const previousWords = new Set(CATEGORIES.slice(0, -3).flatMap(category => category.words));
  assert.deepEqual(CATEGORIES.slice(-3).flatMap(category =>
    category.words.filter(word => previousWords.has(word)).map(word => [category.id, word])),
  [['travel', 'COMPASS'], ['travel', 'BACKPACK'], ['agriculture', 'TRACTOR']]);
  assert.match(read('app/categories.tsx'), /<FlatList data=\{CATEGORIES\}/);
});

test('pre-existing targets and seeded puzzles stay unchanged apart from Food emoji', () => {
  const sha = value => crypto.createHash('sha256').update(value).digest('hex');
  assert.equal(sha(JSON.stringify(original)), '9c8625689afb3fe25334d443a6d182446859983d9da8f294a09d110a9dd05ae6');
  const hash = crypto.createHash('sha256');
  for (const category of original) for (const seed of [undefined, `${category.id}:preservation`]) {
    hash.update(JSON.stringify(generatePuzzle(category, seed)));
  }
  assert.equal(hash.digest('hex'), '30d8afc129ae146e140bbcd05b90f7d9ddc9f1a8382251d5cd938b6fe39e7c47');
});

for (const [id, words] of Object.entries(expected)) {
  const seedCount = ['buildings', 'furniture', 'travel', 'agriculture'].includes(id) ? 100 : 50;
  test(`${id}: all 16 targets generate and can be selected in either direction across ${seedCount} seeds`, () => {
    const category = getCategory(id);
    const before = JSON.stringify(category);
    for (let seed = 0; seed < seedCount; seed++) {
      const puzzle = generatePuzzle(category, seed === 0 ? undefined : `${id}:test:${seed}`);
      assert.equal(puzzle.size, 12);
      assert.deepEqual(puzzle.words, words);
      assert.equal(Object.keys(puzzle.placements).length, 16);
      assert.ok(puzzle.grid.every(row => row.length === 12 && row.every(letter => /^[A-Z]$/.test(letter))));
      for (const word of words) {
        const placed = puzzle.placements[word];
        assert.equal(placed.cells.length, word.length);
        assert.deepEqual(lineCells(placed.start, placed.end, puzzle.size), placed.cells);
        assert.equal(lettersFor(puzzle.grid, placed.cells), word);
        assert.equal(lettersFor(puzzle.grid, lineCells(placed.end, placed.start, 12)).split('').reverse().join(''), word);
      }
    }
    assert.equal(JSON.stringify(category), before);
    assert.deepEqual(generatePuzzle(category), generatePuzzle(category));
  });
}

test('compound targets display naturally while remaining single normalized words', () => {
  const category = getCategory('workshop');
  const labels = category.words.map(word => category.wordLabels?.[word] ?? word);
  assert.equal(labels.filter(label => label === 'Tape Measure').length, 1);
  assert.ok(!category.words.includes('TAPE') && !category.words.includes('MEASURE'));
  assert.equal('Tape Measure'.replace(/\s/g, '').toUpperCase(), 'TAPEMEASURE');
  assert.equal(generatePuzzle(category).placements.TAPEMEASURE.cells.length, 11);
  const kitchen = getCategory('kitchen');
  assert.equal(kitchen.wordLabels?.ROLLINGPIN, 'Rolling Pin');
  assert.equal(kitchen.wordLabels?.CUTTINGBOARD, 'Cutting Board');
  assert.equal(kitchen.words.includes('ROLLING') || kitchen.words.includes('PIN'), false);
  assert.equal(kitchen.words.includes('CUTTING') || kitchen.words.includes('BOARD'), false);
  assert.equal(generatePuzzle(kitchen).placements.ROLLINGPIN.cells.length, 10);
  assert.equal(generatePuzzle(kitchen).placements.CUTTINGBOARD.cells.length, 12);
  const travel = getCategory('travel');
  assert.equal(travel.wordLabels?.SLEEPINGBAG, 'Sleeping Bag');
  assert.equal(generatePuzzle(travel).placements.SLEEPINGBAG.cells.length, 11);
  assert.match(read('app/game.tsx'), /wordLabels=\{category\.wordLabels\}/);
  assert.match(read('app/game.tsx'), /\{wordLabels\?\.\[word\] \?\? word\}/);
});

test('the actual screen handler solves every new word once, with normal scoring and found paths', () => {
  for (const id of Object.keys(expected)) for (const reverse of [false, true]) {
    const puzzle = generatePuzzle(getCategory(id));
    const state = { found: [], paths: {}, score: 0, sounds: [] };
    const foundRef = { current: [] }, selection = { current: [] };
    const snapshot = { foundWords: state.found, foundPaths: state.paths, score: 0, bonusWords: [], elapsedSeconds: 0, timeLeftSeconds: 120 };
    const sessionSnapshotController = { current: {
      snapshot: () => snapshot,
      update(patch) { Object.assign(snapshot, patch); return snapshot; },
    } };
    const solve = screenDeclaration('endSelection', {
      puzzle, foundRef, selectedCellsRef: selection, completionStarted: { current: false },
      completionState: { current: null }, sessionSnapshotController,
      updateSessionSnapshot: patch => sessionSnapshotController.current.update(patch),
      completionBonus: () => 0, getPuzzleCompletionTime: () => snapshot.elapsedSeconds, mode: 'classic',
      setSelectedCells() {},
      lettersFor, BONUS_WORDS: new Set(), bonusWords: [],
      setFoundWords(value) { state.found = value; foundRef.current = value; },
      setFoundPaths(value) { state.paths = value; },
      setScore(value) { state.score = value; },
      scoreFoundWord, playSound(sound) { state.sounds.push(sound); }, setFeedback() {},
      setBonusWords(value) { state.bonuses = value; },
    });
    for (const word of expected[id]) {
      const cells = puzzle.placements[word].cells;
      selection.current = reverse ? [...cells].reverse() : cells;
      solve();
      assert.deepEqual(state.paths[word], cells, word);
    }
    assert.deepEqual(state.found, expected[id]);
    assert.equal(state.score, expected[id].reduce(score => scoreFoundWord(score, true), 0));
    assert.equal(state.sounds.filter(sound => sound === 'correct').length, 16);
    selection.current = puzzle.placements[expected[id][0]].cells;
    solve();
    assert.equal(state.found.length, 16, 'repeat selection cannot increment completion');
  }
});

test('the actual hint handler highlights Tape Measure as one complete target and spends one hint', () => {
  const puzzle = generatePuzzle(getCategory('workshop'));
  let hints = 3, highlight;
  const snapshot = { hints, foundWords: [], foundPaths: {}, score: 0, bonusWords: [], elapsedSeconds: 0, timeLeftSeconds: 120 };
  const sessionSnapshotController = { current: {
    snapshot: () => snapshot,
    update(patch) { Object.assign(snapshot, patch); return snapshot; },
  } };
  const useHint = screenDeclaration('useHint', {
    puzzle, hints, foundRef: { current: puzzle.words.filter(word => word !== 'TAPEMEASURE') },
    hintTimeout: { current: null }, adPaused: { current: false },
    completionStarted: { current: false }, activePuzzleKey: { current: puzzle.id },
    sessionSnapshotController, updateSessionSnapshot: patch => sessionSnapshotController.current.update(patch),
    setHints(value) { hints = value; }, setHintCells(cells) { highlight = cells; },
    setTimeout() { return 1; }, playSound() {}, trackAnalyticsEvent() {}, mode: 'classic',
  });
  useHint();
  assert.equal(hints, 2);
  assert.deepEqual(highlight, puzzle.placements.TAPEMEASURE.cells);
  assert.equal(lettersFor(puzzle.grid, highlight), 'TAPEMEASURE');
});

test('saved category IDs unlock all levels in order without altering earlier progression', () => {
  const levelIds = [
    'human-anatomy', 'emotions', 'workshop', 'mythology', 'kitchen', 'transport',
    'buildings', 'weather', 'school', 'insects', 'festivals', 'furniture', 'travel', 'agriculture',
  ];
  assert.equal(nextCategoryId('human-anatomy', CATEGORIES), 'emotions');
  assert.equal(nextCategoryId('emotions', CATEGORIES), 'workshop');
  assert.deepEqual(levelIds.slice(0, -1).map(id => nextCategoryId(id, CATEGORIES)), levelIds.slice(1));
  assert.equal(nextCategoryId('buildings', CATEGORIES), 'weather');
  assert.equal(nextCategoryId('festivals', CATEGORIES), 'furniture');
  assert.equal(nextCategoryId('agriculture', CATEGORIES), undefined);
  for (let index = 1; index < levelIds.length; index++) {
    const categoryIndex = CATEGORIES.findIndex(category => category.id === levelIds[index]);
    assert.equal(isCategoryUnlocked(categoryIndex, levelIds.slice(0, index - 1), CATEGORIES), false);
    assert.equal(isCategoryUnlocked(categoryIndex, levelIds.slice(0, index), CATEGORIES), true);
  }
  for (let i = 0; i < original.length; i++) for (let count = 0; count <= original.length; count++) {
    const completed = original.slice(0, count).map(category => category.id);
    assert.equal(isCategoryUnlocked(i, completed, CATEGORIES), isCategoryUnlocked(i, completed, original));
  }
  // The same ID-based rule continues to work if another category is added later.
  const extended = [...CATEGORIES, { id: 'future-category' }];
  assert.equal(nextCategoryId('agriculture', extended), 'future-category');
  assert.equal(isCategoryUnlocked(extended.length - 1, ['agriculture'], extended), true);
});

test('all 16-word levels use the expanded word-list layout without changing other levels', () => {
  for (const id of Object.keys(expected)) {
    assert.equal(screenDeclaration('expandedWordCount', {
      onboarding: undefined, daily: undefined, categoryId: id, getCategory,
    }), 16);
    assert.equal(screenDeclaration('expandedWordCount', {
      onboarding: undefined, daily: {}, categoryId: id, getCategory,
    }), 0);
  }
});
