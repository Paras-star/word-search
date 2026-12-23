const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const expected = [
  ['weather', 'Weather', '⛅', 'THUNDER LIGHTNING DRIZZLE DOWNPOUR BLIZZARD HAILSTONE TORNADO CYCLONE MONSOON DROUGHT HEATWAVE FROST FOGBANK RAINBOW HURRICANE SNOWFALL'],
  ['school', 'School', '🏫', 'NOTEBOOK BACKPACK PENCIL ERASER RULER COMPASS PROTRACTOR BLACKBOARD CHALK TEXTBOOK HOMEWORK TIMETABLE CLASSROOM LABORATORY DICTIONARY GRADUATION'],
  ['insects', 'Insects', '🦋', 'BUTTERFLY BEETLE DRAGONFLY GRASSHOPPER FIREFLY LADYBUG ANT TERMITE CRICKET MANTIS CATERPILLAR MOSQUITO HOUSEFLY WASP BUMBLEBEE CICADA'],
  ['festivals', 'Festivals', '🎆', 'DIWALI HOLI EASTER HALLOWEEN CHRISTMAS HANUKKAH EID CARNIVAL OKTOBERFEST THANKSGIVING NEWYEAR HORNBILL DUNKIRK THINGYAN MARDIGRAS MASLENISA'],
];
const appended = [
  ['furniture', 'Furniture', '🛋️', 'SOFA ARMCHAIR BOOKSHELF WARDROBE DRESSER NIGHTSTAND OTTOMAN DESK STOOL CABINET CURTAINS RUG MATTRESS HEADBOARD HAMMOCK BEANBAG'],
  ['travel', 'Travel', '🧳', 'PASSPORT SUITCASE COMPASS BACKPACK TENT SLEEPINGBAG BINOCULARS TRAIL CAMPSITE MAP HOSTEL ITINERARY HIKING RAFTING CLIMBING EXPEDITION'],
  ['agriculture', 'Agriculture', '🚜', 'BARN SILO PLOUGH HARVESTER IRRIGATION SEEDLING GREENHOUSE ORCHARD PASTURE HAYSTACK SCARECROW COMPOST FERTILIZER TRACTOR MILL APIARY'],
];

function loader(mocks = {}) {
  const cache = new Map();
  function load(file) {
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} };
    cache.set(file, module);
    const compiled = ts.transpileModule(read(file), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
      },
    }).outputText;
    new Function('require', 'module', 'exports', compiled)(name => {
      if (name in mocks) return mocks[name];
      if (name.endsWith('.png')) return name;
      const relative = name.startsWith('@/') ? name.slice(2)
        : name.startsWith('.') ? path.join(path.dirname(file), name) : null;
      if (!relative) throw Error(`Unexpected import: ${name}`);
      return load(relative.endsWith('.ts') ? relative : `${relative}.ts`);
    }, module, module.exports);
    return module.exports;
  }
  return load;
}

const load = loader();
const catalog = load('data/categories.ts');
const { CATEGORIES, getCategory } = catalog;
const puzzleApi = load('game/puzzle.ts');
const { generatePuzzle, lineCells, lettersFor, getGridSize } = puzzleApi;
const progression = load('game/progression.ts');
const original = CATEGORIES.slice(0, 22);

// Execute the actual screen's selection handler, rather than approximating its
// target-recognition rule in test code. No application source is changed.
const gameSource = ts.createSourceFile(
  'game.tsx', read('app/game.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX,
);
let handler;
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(gameSource) === 'endSelection') {
    handler = node.initializer.getText(gameSource);
  }
  ts.forEachChild(node, visit);
}
visit(gameSource);
assert.ok(handler, 'the actual gameplay selection handler must exist');
const select = new Function('puzzle', 'lettersFor', 'selection', `
  const selectedCellsRef = { current: selection };
  const completionStarted = { current: false };
  const foundRef = { current: [] };
  const snapshot = { foundWords: [], foundPaths: {}, score: 0, bonusWords: [], elapsedSeconds: 0, timeLeftSeconds: 120 };
  const sessionSnapshotController = { current: {
    snapshot: () => snapshot,
    update(patch) { Object.assign(snapshot, patch); return snapshot; },
  } };
  const updateSessionSnapshot = patch => sessionSnapshotController.current.update(patch);
  const completionState = { current: null };
  const bonusWords = [], BONUS_WORDS = new Set();
  let found = [], paths = {}, score = 0;
  const setSelectedCells = () => {};
  const setFoundWords = value => { found = value; foundRef.current = value; };
  const setFoundPaths = value => { paths = value; };
  const setScore = value => { score = value; };
  const scoreFoundWord = value => value;
  const completionBonus = () => 0, getPuzzleCompletionTime = () => snapshot.elapsedSeconds;
  const mode = 'classic';
  const playSound = () => {}, setFeedback = () => {}, setBonusWords = () => {};
  ${ts.transpileModule(`const endSelection = ${handler};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText}
  endSelection();
  return { found, paths };
`);

test('the four existing additions remain after Buildings and three new categories follow Festivals', () => {
  assert.equal(CATEGORIES.length, 29);
  assert.deepEqual(CATEGORIES.slice(22, 26), expected.map(([id, name, emoji, words]) => ({
    id, name, emoji, words: words.split(' '),
  })));
  assert.deepEqual(CATEGORIES.slice(26), appended.map(([id, name, emoji, words]) => ({
    id, name, emoji, words: words.split(' '),
    ...(id === 'travel' ? { wordLabels: { SLEEPINGBAG: 'Sleeping Bag' } } : {}),
  })));
  assert.equal(new Set(CATEGORIES.map(category => category.id)).size, 29);
  assert.equal(CATEGORIES.slice(22).flatMap(category => category.words).length, 112);
  for (const category of CATEGORIES.slice(22)) {
    assert.equal(category.words.length, 16);
    assert.equal(new Set(category.words).size, 16);
    assert.ok(category.words.every(word => /^[A-Z]+$/.test(word)));
    assert.ok(category.words.every(word => word.length <= 12));
    assert.equal(getCategory(category.id), category);
  }
});

for (const [id] of expected) {
  test(`${id}: 100 deterministic seeds place and recognize all 16 words in both orientations`, () => {
    const category = getCategory(id);
    assert.equal(getGridSize(category.words), 12);
    const directions = new Set();
    for (let seed = 0; seed < 100; seed++) {
      const input = `${id}:validation:${seed}`;
      const puzzle = generatePuzzle(category, input);
      assert.deepEqual(puzzle, generatePuzzle(category, input), input);
      assert.equal(puzzle.size, 12);
      assert.equal(puzzle.grid.length, 12);
      assert.ok(puzzle.grid.every(row => row.length === 12 &&
        row.every(letter => /^[A-Z]$/.test(letter))));
      assert.deepEqual(puzzle.words, category.words);
      assert.equal(Object.keys(puzzle.placements).length, 16);
      for (const word of category.words) {
        const placement = puzzle.placements[word];
        const cells = lineCells(placement.start, placement.end, puzzle.size);
        assert.deepEqual(cells, placement.cells);
        assert.equal(lettersFor(puzzle.grid, cells), word);
        directions.add(`${Math.sign(placement.end.row - placement.start.row)},${Math.sign(placement.end.col - placement.start.col)}`);
        for (const selection of [cells, [...cells].reverse()]) {
          const result = select(puzzle, lettersFor, selection);
          assert.deepEqual(result.found, [word], `${input}: ${word}`);
          assert.deepEqual(result.paths[word], cells);
        }
      }
    }
    assert.equal(directions.size, 8, 'all eight directions exercised');
  });
}

test('all 22 existing category records and 88 seeded puzzles are unchanged', () => {
  assert.equal(sha(JSON.stringify(original)),
    'f4628a5ff9d39136e5d47d6594d5f23312797b10f2a9b41bcdeffc2b11558491');
  const hash = crypto.createHash('sha256');
  for (const category of original) {
    for (const seed of [undefined, `${category.id}:new-category-regression:1`,
      `${category.id}:new-category-regression:2`, `${category.id}:new-category-regression:3`]) {
      hash.update(JSON.stringify(generatePuzzle(category, seed)));
    }
  }
  assert.equal(hash.digest('hex'),
    'dc99fd19d5f162f06ff8052084f28ef21306a997116c35953113772ac376c215');
});

const jsx = (type, props) => ({ type, props });
const all = tree => !tree || typeof tree !== 'object' ? [] : [
  tree, ...[tree.props?.children].flat(Infinity).flatMap(all),
];
function screen(file, categoryId, completedLevels, width = 320) {
  const routes = [];
  const colors = { warning: '#ffd700', accent: '#fafafa', primary: '#123456' };
  const mocks = {
    react: { useState: initial => [initial, () => {}], useEffect: () => {} },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': {
      View: 'View', Text: 'Text', Pressable: 'Pressable', FlatList: 'FlatList',
      Platform: { OS: 'android' }, StyleSheet: { create: styles => styles, absoluteFill: {} },
      useWindowDimensions: () => ({ width, height: 568 }),
    },
    'expo-image': { Image: 'Image' },
    'expo-linear-gradient': { LinearGradient: 'LinearGradient' },
    '@expo/vector-icons': { Feather: 'Feather' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 24, bottom: 16 }) },
    'expo-router': {
      Redirect: 'Redirect', useLocalSearchParams: () => ({ categoryId }),
      useRouter: () => ({ push: route => routes.push(route), replace: route => routes.push(route), back() {} }),
    },
    '@/context/GameProvider': { useGame: () => ({
      coins: 713, hydrated: true, onboardingStep: 6, completedLevels,
    }) },
    '@/data/categories': catalog,
    '@/hooks/useColors': { useColors: () => colors },
    '@/hooks/usePreparedBackground': { usePreparedBackground: () => 'existing-animals-artwork' },
    '@/components/GameUI': { Screen: 'Screen', Header: 'Header', CoinPill: 'CoinPill' },
    '@/components/AdBanner': { AdBanner: 'AdBanner' },
    '@/services/audio': { playSound() {} },
    '@/services/animalBackgroundPreparation': { prepareAnimalBackground: async () => ({}) },
  };
  return { tree: loader(mocks)(file).default(), routes };
}

test('unchanged small-screen picker renders all additions, emojis and unlock states', () => {
  for (const width of [320, 360, 402]) {
    const completed = original.map(category => category.id);
    const { tree, routes } = screen('app/categories.tsx', null, completed, width);
    const list = all(tree).find(node => node.type === 'FlatList');
    assert.equal(list.props.data, CATEGORIES);
    assert.equal(list.props.numColumns, 2);
    assert.equal(list.props.scrollEnabled, true);
    for (let index = 22; index < 26; index++) {
      const item = CATEGORIES[index];
      const card = list.props.renderItem({ item, index });
      assert.equal(card.props.testID, `category-card-${item.id}`);
      assert.ok(all(card).some(node => node.type === 'Text' && node.props.children === item.emoji));
      assert.ok(all(card).some(node => node.type === 'Text' && node.props.children === item.name));
      assert.equal(card.props.disabled, index !== 22);
      const dimensions = card.props.style({ pressed: false }).find(style => style?.width);
      assert.ok(dimensions.width * 2 + 60 <= width);
      if (!card.props.disabled) card.props.onPress();
    }
    assert.deepEqual(routes, [{ pathname: '/mode', params: { categoryId: 'weather' } }]);
  }
});

for (const [id] of expected) {
  test(`${id}: existing mode buttons route to Classic and two-minute Time modes`, () => {
    for (const [buttonId, mode] of [['classic-mode-button', 'classic'], ['time-mode-button', 'time']]) {
      const { tree, routes } = screen('app/mode.tsx', id, CATEGORIES.map(category => category.id));
      const button = all(tree).find(node => node.props.testID === buttonId);
      assert.ok(button);
      button.props.onPress();
      assert.equal(routes[0].pathname, '/game');
      assert.equal(routes[0].params.categoryId, id);
      assert.equal(routes[0].params.mode, mode);
      assert.ok(routes[0].params.seed);
    }
  });
}

test('progression preserves old unlocks and continues from Festivals through Agriculture', () => {
  for (let completedCount = 0; completedCount <= 22; completedCount++) {
    const completed = original.slice(0, completedCount).map(category => category.id);
    for (let index = 0; index < 22; index++) {
      assert.equal(
        progression.isCategoryUnlocked(index, completed, CATEGORIES),
        progression.isCategoryUnlocked(index, completed, original),
      );
    }
  }
  const completed = original.map(category => category.id);
  let previous = 'buildings';
  for (const [id] of expected) {
    assert.equal(progression.nextCategoryId(previous, CATEGORIES), id);
    assert.equal(progression.isCategoryUnlocked(CATEGORIES.findIndex(category => category.id === id), completed, CATEGORIES), true);
    completed.push(id);
    previous = id;
  }
  for (const [id] of appended) {
    assert.equal(progression.nextCategoryId(previous, CATEGORIES), id);
    assert.equal(progression.isCategoryUnlocked(CATEGORIES.findIndex(category => category.id === id), completed, CATEGORIES), true);
    completed.push(id);
    previous = id;
  }
  assert.equal(progression.nextCategoryId('agriculture', CATEGORIES), undefined);
});

test('existing saved coins, completion history and Daily progress load without writes or migration', async () => {
  const progress = {
    coins: 713, completedLevels: original.map(category => category.id),
    onboardingStep: 6, completedDailyPuzzles: ['2026-12-01'],
  };
  const raw = JSON.stringify(progress);
  let writes = 0;
  const storage = loader({
    '@react-native-async-storage/async-storage': {
      getItem: async key => key === '@word-hunt/progress-v2' ? raw : null,
      setItem: async () => { writes++; },
      multiSet: async () => { writes++; },
    },
  })('services/storage.ts');
  assert.equal(storage.PROGRESS_STORAGE_KEY, '@word-hunt/progress-v2');
  assert.deepEqual(await storage.loadProgress(), progress);
  assert.equal(writes, 0);
});

test('instrumented flow snapshots preserve Daily data, generation and persistence files', () => {
  const groups = [
    [['app/endless.tsx', 'components/EndlessCompletion.tsx', 'data/endless/dictionary.json',
      'game/endlessDictionary.ts', 'game/endlessDictionaryIndex.ts', 'game/endlessInitialBoard.ts',
      'game/endlessReplacementGenerator.ts', 'game/endlessSession.ts', 'game/endlessShuffle.ts',
      'game/endlessWordFinder.ts'], '77dc5682874a938380ee6ff550a3d29063a5f7aa4a656e11928b16f5b3508590'],
    [['app/daily.tsx', 'data/dailyWords.ts', 'game/daily.ts', 'game/dailyPuzzle.ts'],
      'd497b7913e7846162bb436b2dce9c1665f8c1c1fb16ebb459069637e10437c33'],
    [['game/progression.ts', 'services/storage.ts'],
      'e1033488153571d4ecb03cabe0bff55eb00e76c97deb17c83aa464b9ca8f0f19'],
    [['app/categories.tsx', 'app/game.tsx', 'app/mode.tsx', 'game/puzzle.ts'],
      '3267c2374527f5ce9d22e738eaba11febaf4418af0bfa87585c5cbe45ec049c3'],
  ];
  for (const [files, expectedHash] of groups) {
    const hash = crypto.createHash('sha256');
    for (const file of [...files].sort()) hash.update(file).update('\0').update(fs.readFileSync(path.join(root, file)));
    assert.equal(hash.digest('hex'), expectedHash);
  }
});
