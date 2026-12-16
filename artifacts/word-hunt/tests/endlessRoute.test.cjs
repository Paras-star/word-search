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
  assert.doesNotMatch(mode, /endless|\/endless/i);
  assert.match(layout, /<Stack\.Screen name="endless"\s*\/>/);
  assert.doesNotMatch(route, /useLocalSearchParams|categoryId|GameProvider|awardCoins|completeLevel/);
  assert.match(route, /createInitialEndlessSession\(ENDLESS_DICTIONARY\)/);
  assert.match(route, /setGrid\(initial\.session\.board\)/);
  assert.match(route, /<EndlessGrid[\s\S]*?grid=\{grid\}/);
  assert.match(route, /testID="endless-grid"/);
  assert.match(route, /useRewardedAd\('endless-hints'\)/);
  assert.match(route, /useRewardedAd\('endless-shuffle'\)/);
  assert.match(route, /INITIAL_HINT_CREDITS = 3/);
  assert.match(route, /INITIAL_SHUFFLE_CREDITS = 1/);
  assert.match(route, /testID="endless-hint-button"/);
  assert.match(route, /testID="endless-shuffle-button"/);
  assert.match(route, /testID="endless-hints-reward-button"/);
  assert.match(route, /testID="endless-shuffle-reward-button"/);
});

test('the session route guards completion and always returns directly to Home', () => {
  const route = read('app/endless.tsx');
  assert.match(route, /testID="endless-end-session"/);
  assert.match(route, /testID="endless-feedback"/);
  assert.match(route, /disabled=\{replacing\}/);
  assert.match(route, /finishedRef\.current = true;[\s\S]*const result = session\.end\(\);[\s\S]*setResults\(result\)/);
  assert.match(route, /const returnToHome = useCallback/);
  assert.ok(route.includes(`router.replace('/')`));
  assert.match(route, /accessibilityLabel="Back to Home"/);
  assert.match(route, /onPress=\{returnToHome\}/);
  assert.match(route, /<EndlessCompletion result=\{results\} onHome=\{returnToHome\} \/>/);
  assert.doesNotMatch(route, /router\.replace\('\/mode'\)|BACK TO MODES|HUNT COMPLETE/);
  assert.doesNotMatch(route, /createCoinReward|awardCoins|countdown|timeLeft/);
});
