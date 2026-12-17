const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('Android release configuration includes the native SDK, App ID, rewarded unit, and test-only dev traffic', () => {
  const app = JSON.parse(read('app.json'));
  const pkg = JSON.parse(read('package.json'));
  const adConfig = read('services/adConfig.ts');
  const nativeService = read('services/ads.native.ts');
  const plugin = app.expo.plugins.find(entry =>
    Array.isArray(entry) && entry[0] === 'react-native-google-mobile-ads');
  const appId = 'ca-app-pub-9827389269181842~4120089237';
  const adUnits = {
    banner: 'ca-app-pub-9827389269181842/1228070692',
    interstitial: 'ca-app-pub-9827389269181842/1693753369',
    rewarded: 'ca-app-pub-9827389269181842/4711116175',
  };

  assert.equal(pkg.dependencies['react-native-google-mobile-ads'], '17.2.0');
  assert.ok(plugin, 'Expo prebuild must include the Google Mobile Ads config plugin');
  assert.deepEqual(plugin[1], {
    androidAppId: appId,
    delayAppMeasurementInit: true,
  });
  assert.deepEqual(app['react-native-google-mobile-ads'], {
    android_app_id: appId,
    delay_app_measurement_init: true,
  });
  for (const [kind, unitId] of Object.entries(adUnits)) {
    const escapedId = unitId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(adConfig, new RegExp(`${kind}:\\s*'${escapedId}'`));
  }
  assert.match(adConfig, /REWARDED_COINS\s*=\s*50/);
  assert.match(nativeService, /Platform\.OS !== 'android'/);
  assert.match(nativeService, /require\('react-native-google-mobile-ads'\)/);
  assert.match(nativeService, /__DEV__\s*\?\s*ads\.TestIds/);
  assert.match(nativeService, /ANDROID_AD_UNITS\[kind\]/);
});
