const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');

function compile(relativePath, imports = {}, globals = {}) {
  const source = fs.readFileSync(path.join(root, relativePath), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  const mockRequire = (name) => {
    if (Object.prototype.hasOwnProperty.call(imports, name)) return imports[name];
    throw new Error(`Unexpected import: ${name}`);
  };
  new Function('require', 'exports', 'module', ...Object.keys(globals), code)(
    mockRequire, module.exports, module, ...Object.values(globals),
  );
  return module.exports;
}

function analyticsHarness({ env = {}, initError = false, captureError = false } = {}) {
  const events = compile('services/analyticsEvents.ts');
  const calls = { initialized: [], captures: [], optOuts: 0 };
  const adapter = {
    initializeAnalyticsClient: async (key, host) => {
      calls.initialized.push({ key, host });
      if (initError) throw new Error('network or SDK failure');
    },
    captureAnalyticsEvent: (event, properties) => {
      if (captureError) throw new Error('SDK capture failure');
      calls.captures.push({ event, properties });
    },
    optOutAnalyticsClient: async () => { calls.optOuts += 1; },
  };
  const api = compile('services/analytics.ts', {
    './analyticsAdapter': adapter,
    './analyticsEvents': events,
  }, { process: { env } });
  return { api, calls, events };
}

test('analytics is default-off and never initializes before explicit consent', () => {
  const { api, calls } = analyticsHarness({
    env: { EXPO_PUBLIC_POSTHOG_KEY: 'test-project-key', EXPO_PUBLIC_POSTHOG_HOST: 'https://analytics.example.test' },
  });
  api.trackAnalyticsEvent('puzzle_started', { mode: 'classic', puzzle_type: 'standard' });
  assert.equal(calls.initialized.length, 0);
  assert.equal(calls.captures.length, 0);
  assert.equal(api.isAnalyticsConsentGranted(), false);
});

test('consent activation captures one app-open event then queued events; opt-out blocks future capture', async () => {
  const { api, calls } = analyticsHarness({
    env: { EXPO_PUBLIC_POSTHOG_KEY: 'test-project-key', EXPO_PUBLIC_POSTHOG_HOST: 'https://analytics.example.test' },
  });
  const activation = api.setAnalyticsConsent(true);
  api.trackAnalyticsEvent('mode_selected', { mode: 'time' });
  assert.equal(await activation, true);
  assert.deepEqual(calls.captures, [
    { event: 'app_opened', properties: {} },
    { event: 'mode_selected', properties: { mode: 'time' } },
  ]);
  await api.setAnalyticsConsent(false);
  api.trackAnalyticsEvent('mode_selected', { mode: 'classic' });
  assert.equal(calls.captures.length, 2);
  assert.equal(calls.optOuts, 1);
  assert.equal(api.isAnalyticsConsentGranted(), false);
});

test('a fast opt-out and re-opt-in serialize SDK state changes without sending stale events', async () => {
  const events = compile('services/analyticsEvents.ts');
  let releaseFirstInit;
  let initCount = 0;
  const transitions = [];
  const adapter = {
    initializeAnalyticsClient: async () => {
      initCount += 1;
      transitions.push(`init-${initCount}-start`);
      if (initCount === 1) await new Promise(resolve => { releaseFirstInit = resolve; });
      transitions.push(`init-${initCount}-end`);
    },
    captureAnalyticsEvent: () => {},
    optOutAnalyticsClient: async () => { transitions.push('opt-out'); },
  };
  const calls = [];
  adapter.captureAnalyticsEvent = (event) => calls.push(event);
  const api = compile('services/analytics.ts', {
    './analyticsAdapter': adapter,
    './analyticsEvents': events,
  }, { process: { env: {
    EXPO_PUBLIC_POSTHOG_KEY: 'test-project-key',
    EXPO_PUBLIC_POSTHOG_HOST: 'https://analytics.example.test',
  } } });

  const first = api.setAnalyticsConsent(true);
  api.trackAnalyticsEvent('mode_selected', { mode: 'classic' });
  await Promise.resolve();
  const optedOut = api.setAnalyticsConsent(false);
  const optedInAgain = api.setAnalyticsConsent(true);
  releaseFirstInit();

  assert.equal(await first, false);
  assert.equal(await optedOut, true);
  assert.equal(await optedInAgain, true);
  assert.deepEqual(transitions, [
    'init-1-start', 'init-1-end', 'opt-out', 'init-2-start', 'init-2-end',
  ]);
  assert.deepEqual(calls, ['app_opened']);
});

test('SDK initialization and event failures stay isolated from callers', async () => {
  const failedInit = analyticsHarness({
    initError: true,
    env: { EXPO_PUBLIC_POSTHOG_KEY: 'test-project-key', EXPO_PUBLIC_POSTHOG_HOST: 'https://analytics.example.test' },
  });
  assert.equal(await failedInit.api.setAnalyticsConsent(true), false);
  assert.doesNotThrow(() => failedInit.api.trackAnalyticsEvent('app_opened', {}));
  assert.equal(failedInit.calls.captures.length, 0);

  const failedCapture = analyticsHarness({
    captureError: true,
    env: { EXPO_PUBLIC_POSTHOG_KEY: 'test-project-key', EXPO_PUBLIC_POSTHOG_HOST: 'https://analytics.example.test' },
  });
  assert.equal(await failedCapture.api.setAnalyticsConsent(true), true);
  assert.doesNotThrow(() => failedCapture.api.trackAnalyticsEvent('puzzle_completed', {
    mode: 'classic', puzzle_type: 'standard', duration_seconds: 90,
  }));
});

test('missing or malformed PostHog configuration fails closed', async () => {
  const missing = analyticsHarness({ env: {} });
  assert.equal(await missing.api.setAnalyticsConsent(true), false);
  assert.equal(missing.calls.initialized.length, 0);
  const malformed = analyticsHarness({
    env: { EXPO_PUBLIC_POSTHOG_KEY: 'test-project-key', EXPO_PUBLIC_POSTHOG_HOST: 'javascript:alert(1)' },
  });
  assert.equal(await malformed.api.setAnalyticsConsent(true), false);
  assert.equal(malformed.calls.initialized.length, 0);
});

test('event validation accepts only the typed schema and rejects words, seeds, and extra properties', () => {
  const { validateAnalyticsEvent } = compile('services/analyticsEvents.ts');
  assert.deepEqual(validateAnalyticsEvent('puzzle_started', {
    mode: 'classic', puzzle_type: 'standard',
  }), {
    event: 'puzzle_started',
    properties: { mode: 'classic', puzzle_type: 'standard' },
  });
  assert.equal(validateAnalyticsEvent('puzzle_started', {
    mode: 'classic', puzzle_type: 'standard', seed: 'unseeded-value',
  }), null);
  assert.equal(validateAnalyticsEvent('puzzle_started', {
    mode: 'classic', puzzle_type: 'standard', found_word: 'SECRET',
  }), null);
  assert.equal(validateAnalyticsEvent('puzzle_started', {
    mode: 'classic', puzzle_type: 'standard', score: 42,
  }), null);
  assert.equal(validateAnalyticsEvent('unknown_event', {}), null);
});

test('analytics consent persists separately and leaves game progress untouched', async () => {
  const values = new Map([
    ['@word-hunt/progress-v2', '{"coins":300,"completedLevels":[]}'],
  ]);
  const storage = {
    getItem: async key => values.get(key) ?? null,
    setItem: async (key, value) => { values.set(key, value); },
  };
  const consent = compile('services/analyticsConsentStorage.ts', {
    '@react-native-async-storage/async-storage': { __esModule: true, default: storage },
  });
  assert.equal(await consent.loadAnalyticsConsent(), false);
  await consent.saveAnalyticsConsent(true);
  assert.equal(values.get(consent.ANALYTICS_CONSENT_KEY), 'granted');
  assert.notEqual(consent.ANALYTICS_CONSENT_KEY, '@word-hunt/progress-v2');
  assert.equal(values.get('@word-hunt/progress-v2'), '{"coins":300,"completedLevels":[]}');
  await consent.saveAnalyticsConsent(false);
  assert.equal(await consent.loadAnalyticsConsent(), false);
});

test('native PostHog adapter opts in explicitly and keeps offline persistence without automatic capture', async () => {
  const instances = [];
  class FakePostHog {
    constructor(key, options) {
      this.key = key;
      this.options = options;
      this.calls = { optIn: 0, optOut: 0, captures: [] };
      instances.push(this);
    }
    async optIn() { this.calls.optIn += 1; }
    async optOut() { this.calls.optOut += 1; }
    capture(...args) { this.calls.captures.push(args); }
  }
  const adapter = compile('services/analyticsAdapter.native.ts', {
    'posthog-react-native': { __esModule: true, default: FakePostHog },
  });
  await adapter.initializeAnalyticsClient('test-project-key', 'https://analytics.example.test');
  adapter.captureAnalyticsEvent('app_opened', {});
  await adapter.optOutAnalyticsClient();
  const [client] = instances;
  assert.equal(client.options.persistence, 'file');
  assert.equal(client.options.defaultOptIn, false);
  assert.equal(client.options.captureAppLifecycleEvents, false);
  assert.equal(client.options.enableSessionReplay, false);
  assert.deepEqual(client.options.errorTracking, {
    autocapture: false,
    exceptionSteps: { enabled: false },
  });
  assert.equal(client.calls.optIn, 1);
  assert.equal(client.calls.optOut, 1);
  assert.deepEqual(client.calls.captures[0][2], { options: { process_person_profile: false } });
});

test('web PostHog adapter disables automatic capture, pageviews, and Session Replay', () => {
  const calls = [];
  const posthog = {
    init: (key, options) => calls.push(['init', key, options]),
    opt_in_capturing: () => calls.push(['opt_in']),
    opt_out_capturing: () => calls.push(['opt_out']),
    capture: (...args) => calls.push(['capture', ...args]),
  };
  const adapter = compile('services/analyticsAdapter.web.ts', {
    'posthog-js': { __esModule: true, default: posthog },
  });
  adapter.initializeAnalyticsClient('test-project-key', 'https://analytics.example.test');
  adapter.captureAnalyticsEvent('app_opened', {});
  adapter.optOutAnalyticsClient();
  const config = calls.find(call => call[0] === 'init')[2];
  assert.equal(config.autocapture, false);
  assert.equal(config.capture_pageview, false);
  assert.equal(config.capture_pageleave, false);
  assert.equal(config.disable_session_recording, true);
  assert.equal(config.capture_exceptions, false);
  assert.equal(config.opt_out_capturing_by_default, true);
  assert.equal(config.person_profiles, 'never');
  assert.ok(calls.some(call => call[0] === 'opt_in'));
  assert.ok(calls.some(call => call[0] === 'opt_out'));
  assert.ok(calls.some(call => call[0] === 'capture'));
});

test('the app has a settings consent control and emits every approved event at a relevant action', () => {
  const sourceFiles = [
    'services/analytics.ts',
    'app/_layout.tsx',
    'app/game.tsx',
    'app/endless.tsx',
    'app/mode.tsx',
    'app/index.tsx',
    'app/reward.tsx',
    'app/treasure-chest.tsx',
    'services/ads.native.ts',
  ];
  const source = sourceFiles.map(file => fs.readFileSync(path.join(root, file), 'utf8')).join('\n');
  const eventNames = [
    'app_opened', 'onboarding_completed', 'mode_selected', 'puzzle_started',
    'puzzle_completed', 'puzzle_abandoned', 'daily_puzzle_started',
    'daily_puzzle_completed', 'endless_session_started', 'endless_session_ended',
    'hint_used', 'shuffle_used', 'rewarded_ad_requested', 'rewarded_ad_impression',
    'rewarded_ad_earned', 'rewarded_ad_failed', 'coins_earned', 'coins_spent',
    'dumpling_awarded', 'dumpling_collected',
  ];
  for (const event of eventNames) {
    assert.ok(source.includes(`'${event}'`), `missing instrumentation for ${event}`);
  }
  const settings = fs.readFileSync(path.join(root, 'components/AudioSettingsModal.tsx'), 'utf8');
  assert.match(settings, /testID="analytics-consent-switch"/);
  assert.match(settings, /useAnalyticsConsent/);
  assert.doesNotMatch(source, /\.identify\s*\(/);
});
