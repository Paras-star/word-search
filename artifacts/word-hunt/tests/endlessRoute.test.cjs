const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Endless Hunt is independently reachable and registered as its own route', () => {
  const home = read('app/index.tsx');
  const mode = read('app/mode.tsx');
  const layout = read('app/_layout.tsx');
  const route = read('app/endless.tsx');

  assert.match(home, /testID="endless-home-button"/);
  assert.match(home, /router\.push\('\/endless'\)/);
  assert.match(mode, /testID="endless-mode-button"/);
  assert.match(mode, /router\.replace\('\/endless'\)/);
  assert.match(layout, /<Stack\.Screen name="endless"\s*\/>/);
  assert.doesNotMatch(route, /useLocalSearchParams|categoryId|GameProvider|awardCoins|completeLevel/);
  assert.match(route, /createInitialEndlessSession\(ENDLESS_DICTIONARY\)/);
  assert.match(route, /setGrid\(initial\.session\.board\)/);
  assert.match(route, /<EndlessGrid[\s\S]*?grid=\{grid\}/);
  assert.match(route, /testID="endless-grid"/);
});

test('the session route includes ending, feedback, replacement locking, and results navigation', () => {
  const route = read('app/endless.tsx');
  assert.match(route, /testID="endless-end-session"/);
  assert.match(route, /testID="endless-feedback"/);
  assert.match(route, /disabled=\{replacing\}/);
  assert.match(route, /BACK TO MODES/);
  assert.match(route, /router\.replace\('\/mode'\)/);
  assert.doesNotMatch(route, /useRewardedAd|createCoinReward|awardCoins|countdown|timeLeft/);
});
