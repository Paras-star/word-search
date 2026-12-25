const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const jsx = (type, props, key) => ({ type, props, key });
const children = node => !node || typeof node !== 'object' ? [] : [
  node, ...[node.props?.children].flat(Infinity).flatMap(children),
];
const find = (tree, id) => children(tree).find(node => node.props?.testID === id);

function load(file, requireMock, globals = {}) {
  const output = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', ...Object.keys(globals), output)(
    requireMock, module, module.exports, ...Object.values(globals),
  );
  return module.exports;
}

function expand(tree) {
  if (!tree || typeof tree !== 'object') return tree;
  if (typeof tree.type === 'function') return expand(tree.type(tree.props));
  return { ...tree, props: { ...tree.props, children: [tree.props?.children].flat(Infinity).map(expand) } };
}

test('native preparation is single-flight and retains the 73 cropped frames and exact catalog art', async () => {
  const frameSources = Array.from({ length: 73 }, (_, index) => `frame-${index}`);
  const dumplings = Array.from({ length: 40 }, (_, index) => ({ id: `d${index}`, asset: 100 + index }));
  const calls = [];
  const cache = load('services/chestPreparation.ts', name => {
    if (name === 'expo-image') return { Image: { loadAsync: async source => {
      calls.push(source);
      return { source, decoded: true };
    } } };
    if (name === '@/data/dumplings') return { DUMPLINGS: dumplings };
    if (name === '@/components/chestAnimationAssets') return { CHEST_FRONT: 'chest-front' };
    if (name === '@/components/chestFrameSources') return { CHEST_FRAME_SOURCES: frameSources };
    throw Error(`Unexpected import ${name}`);
  });
  const first = cache.prepareChestAssets();
  assert.equal(cache.prepareChestAssets(), first);
  const prepared = await first;
  assert.equal(prepared.frames.length, 73);
  assert.equal(prepared.front.source, 'chest-front');
  assert.equal(prepared.dumplings.size, 40);
  assert.equal(prepared.dumplings.get('d17').source, 117);
  assert.deepEqual(calls.filter(source => String(source).startsWith('frame-')), frameSources);
  assert.equal(calls.length, 114);
  for (let i = 0; i < 20; i++) assert.equal(await cache.prepareChestAssets(), prepared);
  assert.equal(calls.length, 114, 'warm visits must reuse decoded frames and reward art');
});

test('the lightweight closed chest can prepare without importing animation frames', async () => {
  let loads = 0;
  const cache = load('services/closedChestPreparation.ts', name => {
    if (name === 'expo-image') return { Image: { loadAsync: async source => {
      loads++;
      return { source, decoded: true };
    } } };
    if (name === '@/components/chestAnimationAssets') return { CHEST_CLOSED: 'closed-frame' };
    throw Error(`Unexpected import ${name}`);
  });
  const first = cache.prepareClosedChest();
  assert.equal(cache.prepareClosedChest(), first);
  assert.equal((await first).source, 'closed-frame');
  assert.equal(cache.getPreparedClosedChest().source, 'closed-frame');
  assert.equal(loads, 1);
});

test('all 73 extracted frame images are static 384px RGBA crops in source order', () => {
  const assets = load('components/chestFrameSources.ts', name => name).CHEST_FRAME_SOURCES;
  assert.equal(assets.length, 73);
  for (let index = 0; index < assets.length; index++) {
    assert.equal(path.basename(assets[index]), `frame-${String(index).padStart(2, '0')}.png`);
    const file = path.resolve(root, 'components', assets[index]);
    assert.ok(fs.existsSync(file), `frame ${index} exists`);
    const bytes = fs.readFileSync(file);
    assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a');
    assert.equal(bytes.readUInt32BE(16), 384);
    assert.equal(bytes.readUInt32BE(20), 384);
    assert.equal(bytes[25], 6, `frame ${index} retains alpha`);
  }
});

test('the native frame clock selects every original 24fps index and clamps both ends', () => {
  const api = load('components/chestAnimationConstants.ts', () => {
    throw Error('Animation constants have no imports');
  });
  assert.equal(api.getChestFrameIndex(-20), 0);
  for (let frame = 0; frame < 73; frame++) {
    assert.equal(api.getChestFrameIndex(frame * 1000 / 24 + 0.01), frame, `frame ${frame}`);
  }
  assert.equal(api.getChestFrameIndex(10_000), 72);
});

test('native playback displays one exact-size image per frame without atlas transforms or animated clipping', () => {
  const renderer = load('components/ChestFrameRenderer.native.tsx', name => {
    if (name === 'react') return { __esModule: true, default: {} };
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
    if (name === 'react-native') return { View: 'View', StyleSheet: { create: value => value } };
    if (name === 'expo-image') return { Image: 'Image' };
    throw Error(`Unexpected import ${name}`);
  });
  const source = fs.readFileSync(path.join(root, 'components/ChestFrameRenderer.native.tsx'), 'utf8');
  assert.doesNotMatch(source, /translateX|translateY|width:\s*'400%'|height:\s*'400%'/);
  const frames = Array.from({ length: 73 }, (_, frame) => ({ frame }));
  for (let frame = 0; frame < frames.length; frame++) {
    const tree = renderer.ChestFrameRenderer({ source: frames[frame], frame, onLoad() {}, onDisplay() {}, onError() {} });
    assert.equal(tree.props.testID, 'chest-video-frames');
    assert.equal(tree.props.children.type, 'Image');
    assert.equal(tree.props.children.props.source, frames[frame]);
    assert.equal(tree.props.children.props.contentFit, 'contain');
    assert.equal(tree.props.children.props.transition, 0);
  }
});

function renderNativeReveal(dumpling) {
  let cursor = 0;
  const hooks = [];
  const react = {
    useRef: initial => {
      const index = cursor++;
      return hooks[index] ??= { current: initial };
    },
    useState: initial => {
      const index = cursor++;
      if (!(index in hooks)) hooks[index] = typeof initial === 'function' ? initial() : initial;
      return [hooks[index], value => { hooks[index] = typeof value === 'function' ? value(hooks[index]) : value; }];
    },
    useCallback: callback => { cursor++; return callback; },
    useEffect: () => { cursor++; },
    useLayoutEffect: () => { cursor++; },
  };
  const cached = {
    frames: Array.from({ length: 73 }, (_, frame) => ({ frame })),
    front: { frame: 'front' },
    dumplings: new Map(),
  };
  const renderer = load('components/ChestFrameRenderer.native.tsx', name => {
    if (name === 'react') return { __esModule: true, default: {} };
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
    if (name === 'react-native') return { View: 'View', StyleSheet: { create: value => value } };
    if (name === 'expo-image') return { Image: 'Image' };
    throw Error(`Unexpected renderer import ${name}`);
  });
  const reanimated = {
    __esModule: true,
    default: { View: 'AnimatedView' },
    cancelAnimation() {},
    Easing: { linear: 'linear' },
    runOnJS: fn => fn,
    useAnimatedReaction() {},
    useAnimatedStyle: callback => ({ read: callback }),
    useSharedValue: initial => ({ value: initial }),
    withTiming: target => target,
  };
  const component = load('components/ChestReveal.native.tsx', name => {
    if (name === 'react') return react;
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'Fragment' };
    if (name === 'react-native') return {
      AppState: { addEventListener: () => ({ remove() {} }) },
      Pressable: 'Pressable', StyleSheet: { create: value => value, absoluteFill: {} }, Text: 'Text', View: 'View',
    };
    if (name === 'expo-image') return { Image: 'Image' };
    if (name === 'react-native-reanimated') return reanimated;
    if (name === '@/services/chestPreparation') return {
      getPreparedChest: () => cached, prepareChestAssets: async () => cached,
    };
    if (name === '@/services/closedChestPreparation') return {
      getPreparedClosedChest: () => ({ frame: 'closed' }), prepareClosedChest: async () => ({ frame: 'closed' }),
    };
    if (name === '@/services/chestEntryScheduling') return { afterChestDisplay: () => () => {} };
    if (name === '@/services/audio') return { playPreparedChestSound() {}, prepareChestAudio: async () => {}, stopSounds() {} };
    if (name === '@/services/dumplingAudio') return { playDumplingSound: async () => {} };
    if (name === './ChestFrameRenderer.native') return renderer;
    if (name === './chestAnimationAssets') return { CHEST_CLOSED: 'closed-frame' };
    if (name === './chestAnimationConstants') return {
      CHEST_DURATION_MS: 3042, CHEST_FPS: 24, CHEST_FRAME_COUNT: 73, DUMPLING_REVEAL_MS: 2458,
      getChestFrameIndex: () => 0,
    };
    throw Error(`Unexpected reveal import ${name}`);
  });
  cursor = 0;
  return expand(component.ChestReveal({ opening: false, dumpling, onRevealed() {} }));
}

test('each selected reward object supplies its exact reveal image, displayed name, rarity, and ID', () => {
  const rewards = [
    { id: 'golden-sunny', name: 'Golden Sunny', rarity: 'Common', asset: 'common-image' },
    { id: 'fire-dumpling', name: 'Fire Dumpling', rarity: 'Rare', asset: 'rare-image' },
    { id: 'aurora-dumpling', name: 'Aurora Dumpling', rarity: 'Epic', asset: 'epic-image' },
    { id: 'dragon-jade', name: 'Dragon Jade', rarity: 'Legendary', asset: 'legendary-image' },
  ];
  for (const dumpling of rewards) {
    const tree = renderNativeReveal(dumpling);
    const artwork = find(tree, 'chest-revealed-artwork');
    const image = find(tree, 'chest-reward-image');
    assert.equal(image.props.source, dumpling.asset);
    assert.equal(image.key, dumpling.id);
    assert.equal(artwork.props.accessibilityLabel, `${dumpling.name}, ${dumpling.rarity}, ${dumpling.id}`);
  }
  const empty = renderNativeReveal(null);
  assert.equal(find(empty, 'chest-reward-image'), undefined, 'a missing selection cannot fall back to unrelated art');
});

test('native chest keeps supported press diagnostics and omits the overwritten responder callback', () => {
  const source = fs.readFileSync(path.join(root, 'components/ChestReveal.native.tsx'), 'utf8');
  assert.match(source, /onPressIn=\{\(\) => logPressEvent\('press-in'\)\}/);
  assert.match(source, /onPressOut=\{\(\) => logPressEvent\('press-out'\)\}/);
  assert.doesNotMatch(source, /onResponderTerminate/);
});
