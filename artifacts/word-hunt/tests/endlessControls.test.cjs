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
  if (fullPath.endsWith('.json')) return require(fullPath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  cache.set(fullPath, module);
  new Function('require', 'module', 'exports', compiled)(
    name => {
      if (name === '@/data/dailyWords') return load('data/dailyWords.ts');
      if (name.startsWith('.')) {
        return load(path.relative(root, path.resolve(
          path.dirname(fullPath),
          /\.(ts|json)$/.test(name) ? name : `${name}.ts`,
        )));
      }
      return require(name);
    },
    module,
    module.exports,
  );
  return module.exports;
}

function screenHarness(options = {}) {
  const states = [];
  const refs = [];
  const effects = [];
  const cleanup = [];
  const hookSlots = [];
  const adCalls = { 'endless-hints': 0, 'endless-shuffle': 0 };
  const adState = {};
  let cursor = 0;
  let tree = null;

  const react = {
    createElement(type, props, ...children) {
      return { type, props: { ...props, children } };
    },
    memo: component => component,
    useRef(initial) {
      const index = cursor++;
      return refs[index] ??= { current: initial };
    },
    useState(initial) {
      const index = cursor++;
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial;
      return [states[index], next => {
        states[index] = typeof next === 'function' ? next(states[index]) : next;
      }];
    },
    useCallback(callback) {
      cursor++;
      return callback;
    },
    useMemo(callback) {
      cursor++;
      return callback();
    },
    useEffect(callback, dependencies) {
      const index = cursor++;
      const previous = hookSlots[index];
      const unchanged = previous
        && previous.dependencies?.length === dependencies?.length
        && previous.dependencies.every((value, i) => Object.is(value, dependencies[i]));
      if (!unchanged) {
        effects.push(() => {
          previous?.cleanup?.();
          hookSlots[index] = { dependencies, cleanup: callback() };
        });
      }
    },
  };

  const colors = {
    foreground: '#1b2733',
    background: '#f8fafb',
    card: '#ffffff',
    border: '#d4dce2',
    buttonBorder: '#d4dce2',
    primary: '#267d72',
    primaryForeground: '#ffffff',
    accent: '#d4ece5',
    mutedForeground: '#687782',
    success: '#24764c',
    warning: '#9f4f29',
  };

  function getAd(placement) {
    if (adState[placement]) return adState[placement];
    const state = { pending: false, loading: false, status: 'idle', resolve: null };
    state.watch = onEarned => {
      adCalls[placement]++;
      state.pending = true;
      state.status = 'pending';
      return new Promise(resolve => {
        state.resolve = result => {
          let finalResult = result;
          if (result === 'earned') {
            const applied = onEarned();
            if (applied === false) finalResult = 'cancelled';
          }
          state.pending = false;
          state.status = finalResult === 'earned'
            ? 'earned'
            : finalResult === 'unavailable'
              ? 'unavailable'
              : finalResult === 'save-failed'
                ? 'failed'
                : 'closed';
          resolve(finalResult);
        };
        if (!options.deferAds) {
          queueMicrotask(() => state.resolve(options.adResult ?? 'earned'));
        }
      });
    };
    adState[placement] = state;
    return state;
  }

  const reactNative = {
    Animated: { View: 'AnimatedView', Value: class {} , timing: () => ({ start() {} }) },
    PanResponder: { create: () => ({ panHandlers: {} }) },
    Platform: { OS: 'web' },
    Pressable: 'Pressable',
    ScrollView: 'ScrollView',
    StyleSheet: { create: styles => styles, absoluteFill: {} },
    Text: 'Text',
    View: 'View',
    useWindowDimensions: () => options.viewport ?? { width: 402, height: 874 },
  };

  const mockRequire = name => {
    if (name === 'react') return { __esModule: true, default: react, ...react };
    if (name === 'react-native') return reactNative;
    if (name === 'expo-image') return { Image: 'Image' };
    if (name === '@expo/vector-icons') return { Feather: 'Feather' };
    if (name === 'expo-router') return {
      useRouter: () => ({ replace() {} }),
      useNavigation: () => ({ addListener: () => () => {} }),
    };
    if (name === 'react-native-safe-area-context') return { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) };
    if (name === '@/components/GameUI') return { Screen: 'Screen', SoftButton: 'SoftButton' };
    if (name === '@/components/EndlessCompletion') return { __esModule: true, default: 'EndlessCompletion' };
    if (name === '@/hooks/useColors') return { useColors: () => colors };
    if (name === '@/hooks/useRewardedAd') return { useRewardedAd: getAd };
    if (name === '@/game/endlessDictionary') return load('game/endlessDictionary.ts');
    if (name === '@/game/endlessSession') return load('game/endlessSession.ts');
    if (name === '@/game/endlessReplacementGenerator') return load('game/endlessReplacementGenerator.ts');
    if (name === '@/game/endlessShuffle') {
      return options.failShuffle
        ? { generateEndlessShuffleBoard() { throw new Error('test shuffle failure'); } }
        : load('game/endlessShuffle.ts');
    }
    if (name === '@/game/puzzle') return { gridCellFromPoint: () => null, lineCells: () => [] };
    if (name === '@/game/responsiveGridLayout') return load('game/responsiveGridLayout.ts');
    if (name === '@/services/audio') return { playSound() {} };
    if (name === '@/services/analytics') return { trackAnalyticsEvent() {} };
    if (name === '@/services/rewardedBenefits') return load('services/rewardedBenefits.ts');
    if (name.startsWith('../assets/')) return 'background';
    throw new Error(`Unexpected import ${name}`);
  };

  const screenSource = fs.readFileSync(path.join(root, 'app/endless.tsx'), 'utf8');
  const compiled = ts.transpileModule(screenSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.React,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', 'console', compiled)(
    mockRequire, module, module.exports, { warn() {} },
  );

  function render() {
    cursor = 0;
    tree = module.exports.default();
    const scheduled = effects.splice(0);
    scheduled.forEach(run => run());
    return tree;
  }

  function find(node, predicate) {
    if (Array.isArray(node)) {
      for (const child of node) {
        const match = find(child, predicate);
        if (match) return match;
      }
      return null;
    }
    if (!node || typeof node !== 'object') return null;
    if (predicate(node)) return node;
    return find(node.props?.children, predicate);
  }

  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  return {
    adCalls,
    render,
    wait,
    findByTestId: testID => find(tree, node => node.props?.testID === testID),
    findGrid: () => find(tree, node => node.type?.name === 'EndlessGrid'),
    press(testID) {
      const node = find(tree, item => item.props?.testID === testID);
      assert.ok(node, `Missing control ${testID}`);
      assert.notEqual(node.props.disabled, true, `${testID} should be enabled`);
      return node.props.onPress();
    },
    finishAd(placement, result) {
      assert.equal(typeof adState[placement]?.resolve, 'function', `${placement} has no pending ad`);
      adState[placement].resolve(result);
    },
    unmount() {
      for (const item of hookSlots) item?.cleanup?.();
    },
  };
}

test('Endless hints highlight an exact word without changing its board or score', async () => {
  const screen = screenHarness();
  screen.render();
  await screen.wait(30);
  screen.render();
  const originalGrid = screen.findGrid().props.grid;
  assert.equal(screen.findByTestId('endless-hint-count').props.children[0], 3);
  assert.equal(screen.findByTestId('endless-score').props.children[0], 0);

  screen.press('endless-hint-button');
  screen.render();
  const grid = screen.findGrid();
  assert.deepEqual(grid.props.grid, originalGrid);
  assert.ok(grid.props.hintedCells.length >= 3);
  assert.equal(screen.findByTestId('endless-hint-count').props.children[0], 2);
  assert.equal(screen.findByTestId('endless-score').props.children[0], 0);
  assert.equal(screen.findByTestId('endless-hint-button').props.disabled, true);
  screen.unmount();
});

test('Endless shuffle replaces the full grid and spends one credit only after success', async () => {
  const screen = screenHarness();
  screen.render();
  await screen.wait(30);
  screen.render();
  const previousGrid = screen.findGrid().props.grid;
  assert.equal(screen.findByTestId('endless-shuffle-count').props.children[0], 1);

  screen.press('endless-shuffle-button');
  await screen.wait(60);
  screen.render();
  const nextGrid = screen.findGrid().props.grid;
  assert.equal(nextGrid.length, 8);
  assert.ok(nextGrid.every(row => row.length === 8));
  assert.notDeepEqual(nextGrid, previousGrid);
  assert.equal(screen.findByTestId('endless-shuffle-count').props.children[0], 0);
  assert.equal(screen.findByTestId('endless-score').props.children[0], 0);
  assert.equal(screen.findByTestId('endless-word-count').props.children[0], 0);
  screen.unmount();
});

test('failed Endless shuffle keeps the same grid and its shuffle credit', async () => {
  const screen = screenHarness({ failShuffle: true });
  screen.render();
  await screen.wait(30);
  screen.render();
  const previousGrid = screen.findGrid().props.grid;

  screen.press('endless-shuffle-button');
  await screen.wait(60);
  screen.render();
  assert.deepEqual(screen.findGrid().props.grid, previousGrid);
  assert.equal(screen.findByTestId('endless-shuffle-count').props.children[0], 1);
  assert.equal(screen.findByTestId('endless-feedback').props.children[0].props.children[0], 'The board could not be shuffled. Try again.');
  screen.unmount();
});

test('reward buttons keep their labels, guard double taps, and grant exactly the earned credits', async () => {
  const screen = screenHarness({ deferAds: true });
  screen.render();
  await screen.wait(30);
  screen.render();

  const hintsButton = screen.findByTestId('endless-hints-reward-button');
  const shuffleButton = screen.findByTestId('endless-shuffle-reward-button');
  assert.equal(hintsButton.props.label, 'Hints+');
  assert.equal(shuffleButton.props.label, 'Shuffle+');
  screen.press('endless-hints-reward-button');
  screen.press('endless-hints-reward-button');
  assert.equal(screen.adCalls['endless-hints'], 1);
  assert.equal(screen.findByTestId('endless-hint-count').props.children[0], 3);
  screen.finishAd('endless-hints', 'earned');
  await screen.wait(0);
  screen.render();
  assert.equal(screen.findByTestId('endless-hint-count').props.children[0], 6);
  assert.deepEqual(screen.findGrid().props.hintedCells, [], 'an earned ad adds credits without auto-revealing a word');
  assert.equal(screen.findByTestId('endless-score').props.children[0], 0);

  const gridBeforeShuffleReward = screen.findGrid().props.grid;
  screen.press('endless-shuffle-reward-button');
  assert.equal(screen.adCalls['endless-shuffle'], 1);
  screen.finishAd('endless-shuffle', 'earned');
  await screen.wait(0);
  screen.render();
  assert.equal(screen.findByTestId('endless-shuffle-count').props.children[0], 2);
  assert.deepEqual(screen.findGrid().props.grid, gridBeforeShuffleReward, 'an earned ad adds a credit without auto-shuffling');
  screen.unmount();
});

test('unavailable rewarded ads leave both session balances unchanged', async () => {
  const screen = screenHarness({ adResult: 'unavailable' });
  screen.render();
  await screen.wait(30);
  screen.render();

  screen.press('endless-hints-reward-button');
  await screen.wait(0);
  screen.render();
  assert.equal(screen.findByTestId('endless-hint-count').props.children[0], 3);
  assert.equal(screen.findByTestId('endless-feedback').props.children[0].props.children[0], 'Rewarded ads are unavailable here.');

  screen.press('endless-shuffle-reward-button');
  await screen.wait(0);
  screen.render();
  assert.equal(screen.findByTestId('endless-shuffle-count').props.children[0], 1);
  screen.unmount();
});
