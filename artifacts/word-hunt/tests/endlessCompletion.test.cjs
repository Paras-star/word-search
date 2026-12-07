const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const jsx = (type, props) => ({ type, props });
const nodes = tree => !tree || typeof tree !== 'object' ? [] : [
  tree, ...[tree.props?.children].flat(Infinity).flatMap(nodes),
];
const find = (tree, id) => nodes(tree).find(node => node.props.testID === id);

function load(file, mocks) {
  const module = { exports: {} };
  const output = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  new Function('require', 'module', 'exports', output)(name => {
    if (name in mocks) return mocks[name];
    if (name.endsWith('.png')) return name;
    throw Error(`Unexpected dependency: ${name}`);
  }, module, module.exports);
  return module.exports;
}

function harness({ width = 402, height = 874, os = 'web' } = {}) {
  const sounds = [];
  const native = {
    View: 'View',
    Text: 'Text',
    Pressable: 'Pressable',
    Platform: { OS: os },
    StyleSheet: { create: value => value, absoluteFill: { position: 'absolute' } },
    useWindowDimensions: () => ({ width, height }),
  };
  const component = load('components/EndlessCompletion.tsx', {
    react: {},
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': native,
    'expo-image': { Image: 'Image' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }) },
    '@/constants/homePalette': { homeColors: {
      gold: '#B77024', goldSoft: '#FFF0D0', softInk: '#59686B',
      ink: '#153D48', tileBorder: '#E7DCC8',
    } },
    '@/services/audio': { playSound: sound => sounds.push(sound) },
  }).default;
  const result = {
    stats: { score: 123, wordsDiscovered: 17, longestWord: 'HOSPITAL', latestWord: 'CAT' },
    durationSeconds: 125,
  };
  const tree = component({ result, onHome: () => {} });
  return { tree, sounds, result, component };
}

test('completion reuses Nice Work, the existing background, and Home Panel artwork', () => {
  const { tree } = harness();
  assert.ok(find(tree, 'endless-completion'));
  const background = find(tree, 'endless-completion-background').props.children;
  assert.match(background.props.source, /backgrounds\/mode-selection-background\.png$/);
  assert.equal(background.props.contentFit, 'cover');
  assert.equal(background.props.contentPosition, 'center');

  const niceWork = find(tree, 'endless-completion-nice-work');
  assert.match(niceWork.props.source, /images\/Nice Work\.png$/);
  assert.equal(niceWork.props.style.aspectRatio, 654 / 382);
  assert.equal(niceWork.props.contentFit, 'contain');
  assert.equal(niceWork.props.transition, 0);

  const home = find(tree, 'endless-completion-home');
  const image = home.props.children;
  assert.equal(home.props.accessibilityLabel, 'Home');
  assert.equal(home.props.style({ pressed: false })[1].aspectRatio, 941 / 265);
  assert.match(image.props.source, /images\/Home Panel\.png$/);
  assert.equal(image.props.contentFit, 'contain');
  assert.equal(image.props.transition, 0);
});

test('all four completion values come from the session result', () => {
  const { tree } = harness();
  const stats = nodes(find(tree, 'endless-completion-stats'))
    .filter(node => node.type?.name === 'Stat')
    .map(node => node.props);
  assert.deepEqual(stats.map(({ label, value }) => [label, value]), [
    ['FINAL SCORE', '123'],
    ['WORDS DISCOVERED', '17'],
    ['LONGEST WORD', 'HOSPITAL'],
    ['SESSION DURATION', '2:05'],
  ]);
  assert.ok(find(tree, 'endless-completion-stats'));
});

test('Home Panel invokes only the supplied Home action once per press', () => {
  let homeCalls = 0;
  const { component, result, sounds } = harness();
  const tree = component({ result, onHome: () => { homeCalls += 1; } });
  find(tree, 'endless-completion-home').props.onPress();
  assert.equal(homeCalls, 1);
  assert.deepEqual(sounds, ['tap']);
});

test('Nice Work, session stats, and Home Panel fit short and tall mobile viewports', () => {
  for (const [width, height] of [[402, 874], [320, 480]]) {
    for (const os of ['web', 'android', 'ios']) {
      const { tree } = harness({ width, height, os });
      const content = find(tree, 'endless-completion-content');
      const padding = Object.assign({}, ...content.props.style);
      const niceWork = find(tree, 'endless-completion-nice-work');
      const home = Object.assign({}, ...find(tree, 'endless-completion-home').props.style({ pressed: false }));
      const stats = Object.assign({}, ...find(tree, 'endless-completion-stats').props.style);
      const niceHeight = niceWork.props.style.width / (654 / 382);
      const totalHeight = niceHeight + stats.height + home.width / home.aspectRatio + padding.gap * 2;
      const availableHeight = height - padding.paddingTop - padding.paddingBottom;

      assert.ok(niceWork.props.style.width > 0);
      assert.ok(home.width > 0);
      assert.ok(totalHeight <= availableHeight + 0.01, `${width}x${height}, ${os}`);
    }
  }
});
