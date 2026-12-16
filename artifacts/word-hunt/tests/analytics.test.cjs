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

test('saved startup consent captures one app-open event then queued events; opt-out blocks future capture', async () => {
  const { api, calls } = analyticsHarness({
    env: { EXPO_PUBLIC_POSTHOG_KEY: 'test-project-key', EXPO_PUBLIC_POSTHOG_HOST: 'https://analytics.example.test' },
  });
  const activation = api.setAnalyticsConsent(true, 'app_startup');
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

test('user opt-in is not reported as an app launch and startup launch capture is deduplicated', async () => {
  const userGrant = analyticsHarness({
    env: { EXPO_PUBLIC_POSTHOG_KEY: 'test-project-key', EXPO_PUBLIC_POSTHOG_HOST: 'https://analytics.example.test' },
  });
  assert.equal(await userGrant.api.setAnalyticsConsent(true, 'user_action'), true);
  assert.deepEqual(userGrant.calls.captures, [
    { event: 'analytics_consent_granted', properties: {} },
  ]);

  const savedGrant = analyticsHarness({
    env: { EXPO_PUBLIC_POSTHOG_KEY: 'test-project-key', EXPO_PUBLIC_POSTHOG_HOST: 'https://analytics.example.test' },
  });
  assert.equal(await savedGrant.api.setAnalyticsConsent(true, 'app_startup'), true);
  assert.equal(await savedGrant.api.setAnalyticsConsent(true, 'app_startup'), true);
  assert.deepEqual(savedGrant.calls.captures, [
    { event: 'app_opened', properties: {} },
  ]);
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
  assert.deepEqual(calls, ['analytics_consent_granted']);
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

test('production requires HTTPS and development HTTP is limited to loopback hosts', async () => {
  const productionHttp = analyticsHarness({
    env: {
      NODE_ENV: 'production',
      EXPO_PUBLIC_POSTHOG_KEY: 'test-project-key',
      EXPO_PUBLIC_POSTHOG_HOST: 'http://analytics.example.test',
    },
  });
  assert.equal(await productionHttp.api.setAnalyticsConsent(true), false);
  assert.equal(productionHttp.calls.initialized.length, 0);

  const devLoopback = analyticsHarness({
    env: {
      NODE_ENV: 'development',
      EXPO_PUBLIC_POSTHOG_KEY: 'test-project-key',
      EXPO_PUBLIC_POSTHOG_HOST: 'http://localhost:8123',
    },
  });
  assert.equal(await devLoopback.api.setAnalyticsConsent(true), true);

  const devRemoteHttp = analyticsHarness({
    env: {
      NODE_ENV: 'development',
      EXPO_PUBLIC_POSTHOG_KEY: 'test-project-key',
      EXPO_PUBLIC_POSTHOG_HOST: 'http://analytics.example.test',
    },
  });
  assert.equal(await devRemoteHttp.api.setAnalyticsConsent(true), false);

  const hostWithCredentials = analyticsHarness({
    env: {
      EXPO_PUBLIC_POSTHOG_KEY: 'test-project-key',
      EXPO_PUBLIC_POSTHOG_HOST: 'https://user:password@analytics.example.test',
    },
  });
  assert.equal(await hostWithCredentials.api.setAnalyticsConsent(true), false);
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
  assert.equal(client.options.disableGeoip, true);
  assert.equal(typeof client.options.customAppProperties, 'function');
  assert.equal(typeof client.options.before_send, 'function');
  assert.equal(client.options.captureAppLifecycleEvents, false);
  assert.equal(client.options.enableSessionReplay, false);
  assert.deepEqual(client.options.customAppProperties({
    $app_version: '1.2.3',
    $app_build: '123',
    $app_name: 'Word Hunt',
    $device_name: 'Pixel',
    $device_manufacturer: 'Google',
    $device_model: 'Pixel 9',
    $os_name: 'Android',
    $os_version: '16',
    $timezone: 'Asia/Calcutta',
    $locale: 'en-IN',
  }), {
    $app_version: '1.2.3',
    $os_name: 'Android',
  });
  const sanitizedNativeEvent = client.options.before_send({
    uuid: 'native-event',
    event: 'puzzle_completed',
    properties: {
      mode: 'classic',
      $app_version: '1.2.3',
      $os_name: 'Android',
      $os_version: '16',
      $device_id: 'pseudonymous-device',
      $session_id: 'native-session',
      $device_name: 'Pixel 9',
      $device_manufacturer: 'Google',
      $device_model: 'Pixel 9',
      $timezone: 'Asia/Calcutta',
      $screen_width: 412,
      $geoip_country_name: 'India',
      $geoip_latitude: 20,
      $geoip_disable: true,
      $set: { $timezone: 'Asia/Calcutta', player_segment: 'casual' },
    },
    $set: { $device_name: 'Pixel 9', player_segment: 'returning' },
    $set_once: { $geoip_country_name: 'India', acquisition: 'organic' },
  });
  assert.equal(sanitizedNativeEvent.properties.$device_name, undefined);
  assert.equal(sanitizedNativeEvent.properties.$device_manufacturer, undefined);
  assert.equal(sanitizedNativeEvent.properties.$device_model, undefined);
  assert.equal(sanitizedNativeEvent.properties.$os_version, undefined);
  assert.equal(sanitizedNativeEvent.properties.$timezone, undefined);
  assert.equal(sanitizedNativeEvent.properties.$screen_width, undefined);
  assert.equal(sanitizedNativeEvent.properties.$geoip_country_name, undefined);
  assert.equal(sanitizedNativeEvent.properties.$geoip_latitude, undefined);
  assert.equal(sanitizedNativeEvent.properties.$geoip_disable, true);
  assert.equal(sanitizedNativeEvent.properties.$device_id, 'pseudonymous-device');
  assert.equal(sanitizedNativeEvent.properties.$session_id, 'native-session');
  assert.equal(sanitizedNativeEvent.properties.$os_name, 'Android');
  assert.equal(sanitizedNativeEvent.properties.$app_version, '1.2.3');
  assert.deepEqual(sanitizedNativeEvent.properties.$set, { player_segment: 'casual' });
  assert.deepEqual(sanitizedNativeEvent.$set, { player_segment: 'returning' });
  assert.deepEqual(sanitizedNativeEvent.$set_once, { acquisition: 'organic' });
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
  let config;
  const gameDeepLink = 'https://word-hunt.example/game?categoryId=animal&seed=739&dailyDate=2026-12-16&puzzleId=puz-5&score=900&time=42';
  const posthog = {
    init: (key, options) => {
      config = options;
      calls.push(['init', key, options]);
    },
    opt_in_capturing: () => calls.push(['opt_in']),
    opt_out_capturing: () => calls.push(['opt_out']),
    capture: (event, properties) => {
      const payload = config.before_send({
        uuid: 'test-event-id',
        event,
        properties: {
          ...properties,
          $session_entry_url: gameDeepLink,
          $session_entry_utm_campaign: 'test-campaign',
          $current_url: gameDeepLink,
          $referrer: gameDeepLink,
          $device_name: 'Pixel 9',
          $device_manufacturer: 'Google',
          $device_model: 'Pixel 9',
          $device_type: 'Mobile',
          $os: 'Android',
          $os_version: '16',
          $browser: 'Chrome',
          $browser_version: '143',
          $timezone: 'Asia/Calcutta',
          $locale: 'en-IN',
          $screen_width: 412,
          $geoip_country_name: 'India',
          $geoip_latitude: 20,
          $device_id: 'pseudonymous-web-device',
          $session_id: 'web-session',
          $window_id: 'web-window',
          $set: { $device_name: 'Pixel 9', $timezone: 'Asia/Calcutta', player_segment: 'casual' },
          $set_once: { $geoip_country_name: 'India', acquisition: 'organic' },
        },
        $set: { $current_url: gameDeepLink, $device_name: 'Pixel 9', player_segment: 'casual' },
        $set_once: { $initial_current_url: gameDeepLink, $geoip_country_name: 'India' },
      });
      calls.push(['capture', payload]);
    },
  };
  const adapter = compile('services/analyticsAdapter.web.ts', {
    'posthog-js': { __esModule: true, default: posthog },
  });
  adapter.initializeAnalyticsClient('test-project-key', 'https://analytics.example.test');
  adapter.captureAnalyticsEvent('puzzle_completed', {
    mode: 'classic', puzzle_type: 'standard', duration_seconds: 50,
  });
  adapter.optOutAnalyticsClient();
  const clientConfig = calls.find(call => call[0] === 'init')[2];
  assert.equal(clientConfig.autocapture, false);
  assert.equal(clientConfig.capture_pageview, false);
  assert.equal(clientConfig.capture_pageleave, false);
  assert.equal(clientConfig.disable_session_recording, true);
  assert.equal(clientConfig.capture_exceptions, false);
  assert.equal(clientConfig.opt_out_capturing_by_default, true);
  assert.equal(clientConfig.person_profiles, 'never');
  assert.equal(clientConfig.disableDeviceModel, true);
  assert.equal(typeof clientConfig.before_send, 'function');
  assert.ok(calls.some(call => call[0] === 'opt_in'));
  assert.ok(calls.some(call => call[0] === 'opt_out'));
  const captured = calls.find(call => call[0] === 'capture')[1];
  assert.equal(captured.properties.mode, 'classic');
  assert.equal(captured.properties.duration_seconds, 50);
  assert.equal(captured.properties.$session_entry_url, undefined);
  assert.equal(captured.properties.$session_entry_utm_campaign, undefined);
  assert.equal(captured.properties.$current_url, undefined);
  assert.equal(captured.properties.$referrer, undefined);
  assert.equal(captured.properties.$device_name, undefined);
  assert.equal(captured.properties.$device_manufacturer, undefined);
  assert.equal(captured.properties.$device_model, undefined);
  assert.equal(captured.properties.$device_type, undefined);
  assert.equal(captured.properties.$os_version, undefined);
  assert.equal(captured.properties.$browser_version, undefined);
  assert.equal(captured.properties.$timezone, undefined);
  assert.equal(captured.properties.$locale, undefined);
  assert.equal(captured.properties.$screen_width, undefined);
  assert.equal(captured.properties.$geoip_country_name, undefined);
  assert.equal(captured.properties.$geoip_latitude, undefined);
  assert.equal(captured.properties.$geoip_disable, true);
  assert.equal(captured.properties.$device_id, 'pseudonymous-web-device');
  assert.equal(captured.properties.$session_id, 'web-session');
  assert.equal(captured.properties.$window_id, 'web-window');
  assert.equal(captured.properties.$os, 'Android');
  assert.equal(captured.properties.$browser, 'Chrome');
  assert.deepEqual(captured.properties.$set, { player_segment: 'casual' });
  assert.deepEqual(captured.properties.$set_once, { acquisition: 'organic' });
  assert.equal(captured.$set.$current_url, undefined);
  assert.equal(captured.$set.$device_name, undefined);
  assert.equal(captured.$set.player_segment, 'casual');
  assert.equal(captured.$set_once.$initial_current_url, undefined);
  assert.equal(captured.$set_once.$geoip_country_name, undefined);
  assert.doesNotMatch(
    JSON.stringify(captured),
    /categoryId|seed=|dailyDate|puzzleId|score=|time=42/,
  );
});

test('installed native SDK retains an offline event after opt-out and sends it after restart', async () => {
  const nativeEntry = require.resolve('posthog-react-native', { paths: [root] });
  const coreEntry = require.resolve('@posthog/core', { paths: [path.dirname(nativeEntry)] });
  const { PostHogCoreStateless, PostHogPersistedProperty } = require(coreEntry);
  const persisted = new Map();
  const delivered = [];

  class NativeQueueProbe extends PostHogCoreStateless {
    constructor(online, defaultOptIn) {
      super('public-test-project-key', {
        host: 'https://analytics.example.test',
        defaultOptIn,
        flushAt: 20,
        flushInterval: 0,
        fetchRetryCount: 0,
        disableCompression: true,
      });
      this.online = online;
    }
    getPersistedProperty(key) { return persisted.get(key); }
    setPersistedProperty(key, value) {
      if (value == null) persisted.delete(key);
      else persisted.set(key, value);
    }
    getLibraryId() { return 'queue-test'; }
    getLibraryVersion() { return '1'; }
    getCustomUserAgent() { return 'analytics-queue-test'; }
    async fetch(_url, options) {
      if (!this.online) throw new Error('offline');
      const payload = JSON.parse(options.body);
      delivered.push(...payload.batch.map(item => item.event));
      return { status: 200, text: async () => '', json: async () => ({}) };
    }
  }

  const onlineConsentClient = new NativeQueueProbe(false, true);
  onlineConsentClient.enqueue('capture', {
    event: 'captured_while_consented',
    properties: { mode: 'classic' },
  });
  await assert.rejects(onlineConsentClient.flush(), /Network error/);
  assert.equal(
    persisted.get(PostHogPersistedProperty.Queue).length,
    1,
    'failed offline delivery remains persisted',
  );

  await onlineConsentClient.optOut();
  assert.equal(onlineConsentClient.optedOut, true);
  assert.equal(
    persisted.get(PostHogPersistedProperty.Queue).length,
    1,
    'opt-out does not purge the queue',
  );
  onlineConsentClient.enqueue('capture', {
    event: 'captured_after_optout',
    properties: {},
  });
  assert.equal(
    persisted.get(PostHogPersistedProperty.Queue).length,
    1,
    'opt-out blocks new queue entries',
  );

  const restartedOptedOutClient = new NativeQueueProbe(true, false);
  await restartedOptedOutClient.flush();
  assert.equal(restartedOptedOutClient.optedOut, true);
  assert.deepEqual(delivered, ['captured_while_consented']);
  assert.equal(persisted.get(PostHogPersistedProperty.Queue).length, 0);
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
    'app_opened', 'analytics_consent_granted', 'onboarding_completed', 'mode_selected', 'puzzle_started',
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
  assert.match(settings, /off by default/i);
  assert.match(settings, /no name, email, or account/i);
  assert.match(settings, /persistent pseudonymous ID/i);
  assert.match(settings, /turn analytics off at any time/i);
  assert.match(settings, /queued while offline may still be sent after opt-out/i);
  assert.doesNotMatch(settings, /anonymous/i);
  assert.doesNotMatch(source, /\.identify\s*\(/);
});
