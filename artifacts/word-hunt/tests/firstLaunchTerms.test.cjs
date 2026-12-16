const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');

function compile(relativePath, imports = {}) {
  const source = fs.readFileSync(path.join(root, relativePath), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'exports', 'module', code)(
    (name) => {
      if (Object.prototype.hasOwnProperty.call(imports, name)) return imports[name];
      throw new Error(`Unexpected import: ${name}`);
    },
    module.exports,
    module,
  );
  return module.exports;
}

function storageHarness(initial = []) {
  const values = new Map(initial);
  const storage = {
    getItem: async (key) => values.get(key) ?? null,
    setItem: async (key, value) => { values.set(key, value); },
  };
  const api = compile('services/firstLaunchAcceptanceStorage.ts', {
    '@react-native-async-storage/async-storage': { __esModule: true, default: storage },
  });
  return { api, values, storage };
}

test('a fresh installation starts with the Terms notice pending', async () => {
  const { api } = storageHarness();
  assert.equal(await api.loadTermsAcceptance(), false);
});

test('the game routes do not mount while acceptance or consent is still loading', () => {
  const gate = fs.readFileSync(path.join(root, 'components/FirstLaunchTermsGate.tsx'), 'utf8');
  assert.match(gate, /if \(!acceptanceLoaded \|\| !analytics\.hydrated\)/);
  assert.match(gate, /if \(accepted\) return <>\{children\}<\/>;/);
  assert.match(gate, /testID="first-launch-terms-gate"/);
});

test('acceptance is stored under its own persistent AsyncStorage key', async () => {
  const { api, values } = storageHarness();
  await api.saveTermsAcceptance(true);
  assert.equal(values.get('@word-hunt/terms-acceptance-v1'), 'accepted');
  assert.equal(await api.loadTermsAcceptance(), true);
});

test('acceptance is saved before the provider grants analytics consent', async () => {
  const { api, values } = storageHarness();
  const completed = await api.completeFirstLaunchAcceptance(async () => {
    assert.equal(values.get(api.TERMS_ACCEPTANCE_KEY), 'accepted');
    return true;
  });
  assert.equal(completed, true);
});

test('the saved Terms flag bypasses the notice after an app restart', async () => {
  const firstRun = storageHarness();
  await firstRun.api.saveTermsAcceptance(true);
  const restarted = storageHarness([...firstRun.values]);
  assert.equal(await restarted.api.loadTermsAcceptance(), true);
});

test('the same acceptance flag remains valid after app updates', async () => {
  const beforeUpdate = storageHarness();
  await beforeUpdate.api.saveTermsAcceptance(true);
  const afterUpdate = storageHarness([...beforeUpdate.values]);
  assert.equal(afterUpdate.api.TERMS_ACCEPTANCE_KEY, beforeUpdate.api.TERMS_ACCEPTANCE_KEY);
  assert.equal(await afterUpdate.api.loadTermsAcceptance(), true);
});

test('existing installations without the new flag see the notice once', async () => {
  const existing = storageHarness([
    ['@word-hunt/progress-v2', '{"coins":480,"completedLevels":["forest-1"]}'],
  ]);
  assert.equal(await existing.api.loadTermsAcceptance(), false);
  await existing.api.saveTermsAcceptance(true);
  assert.equal(await existing.api.loadTermsAcceptance(), true);
});

test('accepting the notice does not overwrite game progress', async () => {
  const progress = '{"coins":480,"completedLevels":["forest-1"]}';
  const { api, values } = storageHarness([['@word-hunt/progress-v2', progress]]);
  await api.completeFirstLaunchAcceptance(async () => true);
  assert.equal(values.get('@word-hunt/progress-v2'), progress);
});

test('an accepted analytics preference stays enabled after restart', async () => {
  const { values, storage } = storageHarness();
  const consent = compile('services/analyticsConsentStorage.ts', {
    '@react-native-async-storage/async-storage': { __esModule: true, default: storage },
  });
  await consent.saveAnalyticsConsent(true);
  const restartedConsent = compile('services/analyticsConsentStorage.ts', {
    '@react-native-async-storage/async-storage': {
      __esModule: true,
      default: { ...storage, getItem: async (key) => values.get(key) ?? null },
    },
  });
  assert.equal(await restartedConsent.loadAnalyticsConsent(), true);
});

test('a later Settings opt-out stays disabled after restart despite accepted Terms', async () => {
  const { values, storage } = storageHarness();
  const terms = compile('services/firstLaunchAcceptanceStorage.ts', {
    '@react-native-async-storage/async-storage': { __esModule: true, default: storage },
  });
  const consent = compile('services/analyticsConsentStorage.ts', {
    '@react-native-async-storage/async-storage': { __esModule: true, default: storage },
  });
  await terms.saveTermsAcceptance(true);
  await consent.saveAnalyticsConsent(false);
  const restartedTerms = compile('services/firstLaunchAcceptanceStorage.ts', {
    '@react-native-async-storage/async-storage': { __esModule: true, default: storage },
  });
  const restartedConsent = compile('services/analyticsConsentStorage.ts', {
    '@react-native-async-storage/async-storage': { __esModule: true, default: storage },
  });
  assert.equal(await restartedTerms.loadTermsAcceptance(), true);
  assert.equal(await restartedConsent.loadAnalyticsConsent(), false);
  assert.notEqual(terms.TERMS_ACCEPTANCE_KEY, consent.ANALYTICS_CONSENT_KEY);
});

test('the accept control prevents duplicate submissions and is the only button', () => {
  const gate = fs.readFileSync(path.join(root, 'components/FirstLaunchTermsGate.tsx'), 'utf8');
  assert.match(gate, /acceptanceInFlight\.current \|\| saving/);
  assert.match(gate, /disabled=\{saving \|\| !analytics\.hydrated\}/);
  assert.equal((gate.match(/accessibilityRole="button"/g) ?? []).length, 1);
  assert.equal((gate.match(/testID="accept-terms-button"/g) ?? []).length, 1);
});

test('native and web use the same acceptance gate and existing consent adapters', () => {
  const layout = fs.readFileSync(path.join(root, 'app/_layout.tsx'), 'utf8');
  const gate = fs.readFileSync(path.join(root, 'components/FirstLaunchTermsGate.tsx'), 'utf8');
  const nativeAdapter = fs.readFileSync(path.join(root, 'services/analyticsAdapter.native.ts'), 'utf8');
  const webAdapter = fs.readFileSync(path.join(root, 'services/analyticsAdapter.web.ts'), 'utf8');
  assert.match(layout, /<FirstLaunchTermsGate>/);
  assert.match(gate, /useAnalyticsConsent/);
  assert.match(nativeAdapter, /disableGeoip: true/);
  assert.match(webAdapter, /\$geoip_disable/);
});
