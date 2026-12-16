const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const jsx = (type, props, key) => ({ type, props, key });
const nodes = tree => !tree || typeof tree !== 'object' ? [] : [
  tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes),
];
const find = (tree, id) => nodes(tree).find(node => node.props?.testID === id);
const style = value => Object.assign({}, ...[value].flat(Infinity).filter(Boolean));
const expand = tree => {
  if (!tree || typeof tree !== 'object') return tree;
  if (typeof tree.type === 'function') return expand(tree.type(tree.props));
  return { ...tree, props: { ...tree.props, children: [tree.props?.children].flat(Infinity).map(expand) } };
};

function harness({ width = 390, height = 844, os = 'android', gameOver = false, adsSupported = true } = {}) {
  const params = { categoryId: 'animals', score: '1650', time: '124', ...(gameOver ? { gameOver: '1' } : {}) };
  const routes = [], writes = [], effects = [], slots = [];
  let cursor = 0, ready = true;
  const react = {
    useRef: initial => { const index = cursor++; return slots[index] ??= { current: initial }; },
    useState: initial => {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [slots[index], next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next; }];
    },
    useEffect: (fn, deps = []) => {
      const index = cursor++;
      const previous = slots[index];
      if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
        slots[index] = { deps };
        effects.push(fn);
      }
    },
  };
  const colors = {
    background: '#FFF9EF', ink: '#153D48', softInk: '#59686B', teal: '#175C6C',
    gold: '#B77024', goldSoft: '#FFF0D0', tileBorder: '#E7DCC8',
  };
  const native = {
    Platform: { OS: os }, Pressable: 'Pressable', ScrollView: 'ScrollView', StyleSheet: {
      absoluteFill: { position: 'absolute' }, create: value => value,
    }, Text: 'Text', View: 'View',
    useWindowDimensions: () => ({ width, height }),
  };
  const source = fs.readFileSync(path.join(root, 'app/results.tsx'), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  const module = { exports: {} };
  const calls = { ads: 0, rewards: 0 };
  new Function('require', 'module', 'exports', code)(name => {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'Fragment' };
    if (name === 'react-native') return native;
    if (name === 'expo-image') return { Image: 'Image' };
    if (name === 'expo-router') return {
      Redirect: 'Redirect', useLocalSearchParams: () => params,
      useRouter: () => ({ replace: route => routes.push(route) }),
    };
    if (name === 'react-native-safe-area-context') return {
      useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 8, right: 8 }),
    };
    if (name === '@/components/IntroCompletion') return { __esModule: true, default: 'IntroCompletion' };
    if (name === '@/components/DailyCompletion') return { __esModule: true, default: 'DailyCompletion' };
    if (name === '@/data/categories') return {
      CATEGORIES: [{ id: 'animals' }, { id: 'food' }],
      getCategory: () => ({ id: 'animals', name: 'Animals' }),
    };
    if (name === '@/game/progression') return { nextCategoryId: () => 'food' };
    if (name === '@/game/onboarding') return { getOnboardingStep: () => undefined };
    if (name === '@/game/daily') return { parseLocalDateKey: () => null };
    if (name === '@/game/scoring') return { formatTime: seconds => `formatted:${seconds}` };
    if (name === '@/constants/homePalette') return { homeColors: colors };
    if (name === '@/context/GameProvider') return {
      useGame: () => ({ awardCoins: async amount => writes.push(amount), completedDailyPuzzles: [], onboardingStep: 6 }),
    };
    if (name === '@/services/ads') return {
      isAdsSupported: () => adsSupported,
      isRewardedReady: () => ready,
      prepareAds: async () => { calls.ads++; },
      subscribeToAds: () => () => {},
      watchRewardedForCoins: async callback => {
        calls.rewards++;
        ready = false;
        await callback(50);
        return 'earned';
      },
    };
    if (name === '@/services/adConfig') return { REWARDED_COINS: 50 };
    if (name === '@/services/adDiagnostics') return { logAd() {} };
    if (name === '@/services/nightBackgroundPreparation') return { warmNightBackground() {} };
    if (name.endsWith('.png')) return name;
    throw Error(`Unexpected import ${name}`);
  }, module, module.exports);

  function render() {
    cursor = 0;
    effects.length = 0;
    const tree = expand(module.exports.default());
    for (const effect of effects.splice(0)) effect();
    return tree;
  }
  render();
  const tree = render();
  return { tree, render, routes, writes, calls, params, colors };
}

test('level completion uses the exact background, Nice Work illustration, panel artwork, and supplied score values', () => {
  const h = harness();
  const background = find(h.tree, 'level-completion-background').props.children[0];
  assert.match(JSON.stringify(background), /mode-selection-background\.png/);
  assert.equal(background.props.contentFit, 'cover');
  assert.equal(background.props.contentPosition, 'center');

  const artwork = find(h.tree, 'level-completion-nice-work');
  assert.match(artwork.props.source, /Nice Work\.png$/);
  assert.equal(style(artwork.props.style).aspectRatio, 654 / 382);
  assert.equal(artwork.props.contentFit, 'contain');

  for (const [id, value, label] of [
    ['result-score', '1650', 'FINAL SCORE'],
    ['result-time', 'formatted:124', 'SESSION DURATION'],
    ['result-coins', '+50', 'COINS EARNED'],
    ['watch-rewarded-ad-value', '+50 COINS', 'WATCH AD'],
  ]) {
    const node = find(h.tree, id);
    assert.deepEqual(node.props.children, [value]);
    const container = find(h.tree, id === 'watch-rewarded-ad-value' ? 'watch-rewarded-ad' : `${id}-stat`);
    assert.ok(nodes(container).some(child => [child.props.children].flat().join('') === label));
  }
  const stats = style(find(h.tree, 'level-completion-stats').props.style);
  assert.equal(stats.backgroundColor, h.colors.goldSoft);
  assert.equal(stats.borderColor, h.colors.gold);
  assert.equal(stats.borderWidth, 2);
  assert.equal(style(find(h.tree, 'result-score-stat').props.style).width, '50%');
  assert.equal(style(find(h.tree, 'result-time-stat').props.style).width, '50%');
  assert.equal(style(find(h.tree, 'result-score-stat').props.style).borderRightColor, h.colors.tileBorder);
  assert.equal(style(find(h.tree, 'result-time-stat').props.style).borderBottomColor, h.colors.tileBorder);
});

test('full-screen Results artwork shows through the scroll layer without blocking controls', () => {
  for (const os of ['web', 'android', 'ios']) {
    const h = harness({ os });
    const screen = find(h.tree, 'level-completion-screen');
    const rootStyle = style(screen.props.style);
    assert.equal(rootStyle.backgroundColor, h.colors.background, `${os}: keep the fallback background`);

    const layer = find(h.tree, 'level-completion-background');
    assert.equal(layer.props.pointerEvents, 'none', `${os}: the image must not intercept input`);
    assert.equal(style(layer.props.style).position, 'absolute', `${os}: keep the image behind content`);

    const image = layer.props.children[0];
    assert.match(image.props.source, /backgrounds\/mode-selection-background\.png$/);
    assert.deepEqual(style(image.props.style), { width: '100%', height: '100%' });
    assert.equal(image.props.contentFit, 'cover');
    assert.equal(image.props.contentPosition, 'center');
    assert.equal(image.props.accessible, false);
    assert.ok(fs.existsSync(path.join(root, 'assets/images/backgrounds/mode-selection-background.png')));

    const scroll = find(h.tree, 'level-completion-content');
    const scrollStyle = style(scroll.props.style);
    assert.equal(scrollStyle.flex, 1, `${os}: scroll content should fill the screen`);
    assert.equal(scrollStyle.backgroundColor, 'transparent', `${os}: show the background through the scroll layer`);
    assert.ok(find(h.tree, 'results-next'));
    assert.ok(find(h.tree, 'results-home'));
  }
});

test('full Next and Home panel images are clickable, preserve ratios, and keep existing routes without another ad', () => {
  for (const [id, filename, ratio, destination] of [
    ['results-next', 'Next Panel.png', 956 / 261, { pathname: '/mode', params: { categoryId: 'food' } }],
    ['results-home', 'Home Panel.png', 941 / 265, '/'],
  ]) {
    const h = harness();
    const button = find(h.tree, id);
    assert.equal(button.type, 'Pressable');
    assert.equal(button.props.accessibilityRole, 'button');
    const image = button.props.children[0];
    assert.match(image.props.source, new RegExp(filename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'));
    assert.equal(image.props.contentFit, 'contain');
    assert.equal(style(button.props.style({ pressed: false })).aspectRatio, ratio);
    button.props.onPress();
    assert.deepEqual(h.routes.at(-1), destination);
    assert.doesNotMatch(JSON.stringify(h.tree), /PLAY AGAIN/);
    assert.equal(h.routes.length, 1);
  }
});

test('Watch Ad awards through the existing rewarded callback and stays disabled until ready', async () => {
  const h = harness();
  assert.equal(find(h.tree, 'watch-rewarded-ad').props.disabled, true);
  await Promise.resolve();
  await Promise.resolve();
  const button = find(h.render(), 'watch-rewarded-ad');
  assert.equal(button.props.disabled, false);
  button.props.onPress();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(h.calls.rewards, 1);
  assert.deepEqual(h.writes, [50]);
});

test('rapid Results Watch Ad taps start one reward request and award exactly 50 coins', async () => {
  const h = harness();
  await Promise.resolve();
  await Promise.resolve();
  const button = find(h.render(), 'watch-rewarded-ad');
  button.props.onPress();
  button.props.onPress();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(h.calls.rewards, 1);
  assert.deepEqual(h.writes, [50]);
});

test('web shows a cream-and-gold Watch Ad panel that is disabled and never loads or grants an ad reward', () => {
  const h = harness({ os: 'web', adsSupported: false });
  const button = find(h.tree, 'watch-rewarded-ad');
  assert.ok(button, 'the browser Results panel remains visually complete');
  assert.equal(button.props.disabled, true);
  assert.equal(button.props.accessibilityState.disabled, true);
  assert.equal(button.props.onPress, undefined, 'web has no ad or coin-award handler');
  const panelText = nodes(button).filter(node => node.type === 'Text')
    .map(node => [node.props.children].flat().join(''));
  assert.deepEqual(panelText, ['WATCH AD', '+50 COINS']);
  const panelStyle = style(button.props.style({ pressed: false }));
  assert.equal(panelStyle.backgroundColor, h.colors.goldSoft);
  assert.equal(panelStyle.opacity, undefined, 'disabled styling must retain the reference panel contrast');
  assert.equal(style(find(button, 'watch-rewarded-ad-value').props.style).color, h.colors.ink);
  assert.equal(style(find(button, 'watch-rewarded-ad-value').props.style).fontSize, 21);
  assert.equal(style(find(h.tree, 'level-completion-stats').props.style).borderColor, h.colors.gold);
  assert.equal(style(find(h.tree, 'result-score-stat').props.style).width, '50%');
  assert.equal(style(find(h.tree, 'result-time-stat').props.style).width, '50%');
  assert.equal(h.calls.ads, 0, 'web must not prepare an ad');
  button.props.onPress?.();
  assert.equal(h.calls.rewards, 0);
  assert.deepEqual(h.writes, []);
});

test('iOS keeps its existing three-value panel when rewarded ads are unsupported', () => {
  const h = harness({ os: 'ios', adsSupported: false });
  assert.equal(find(h.tree, 'watch-rewarded-ad'), undefined);
  assert.equal(style(find(h.tree, 'result-score-stat').props.style).width, '33.333%');
  assert.equal(style(find(h.tree, 'result-time-stat').props.style).width, '33.333%');
  assert.equal(style(find(h.tree, 'result-coins-stat').props.style).width, '33.333%');
});

test('small, portrait, and landscape viewports preserve button proportions and safe-area padding', () => {
  for (const [width, height] of [[320, 480], [390, 844], [430, 932], [915, 412]]) {
    const h = harness({ width, height });
    const scroll = find(h.tree, 'level-completion-content');
    const content = style(scroll.props.contentContainerStyle);
    assert.equal(content.paddingTop, 40);
    assert.equal(content.paddingBottom, 32);
    const next = style(find(h.tree, 'results-next').props.style({ pressed: false }));
    const home = style(find(h.tree, 'results-home').props.style({ pressed: false }));
    assert.ok(next.width <= width - 64);
    assert.ok(home.width <= width - 64);
    assert.equal(next.aspectRatio, 956 / 261);
    assert.equal(home.aspectRatio, 941 / 265);
    assert.ok(next.minHeight >= 48 && home.minHeight >= 48);
  }
});

test('game-over results preserve +0 coins and Home while omitting Next and the old replay action', () => {
  const h = harness({ gameOver: true });
  assert.equal(find(h.tree, 'level-completion-nice-work'), undefined);
  assert.equal(find(h.tree, 'result-coins').props.children[0], '+0');
  assert.equal(find(h.tree, 'results-next'), undefined);
  assert.ok(find(h.tree, 'results-home'));
  assert.doesNotMatch(JSON.stringify(h.tree), /PLAY AGAIN/);
});
