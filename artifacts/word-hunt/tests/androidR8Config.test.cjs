const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const appConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8'),
).expo;
const easConfig = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'eas.json'), 'utf8'),
);
const {
  addMaterialEdgeToEdgeFix,
  ensureOptimizedResourceShrinking,
  useOptimizedProguardFile,
} = require('../plugins/withAndroidReleaseBuildConfig');

const optimizedResourceShrinkingKey =
  'android.r8.optimizedResourceShrinking';

test('preserves app versions and retains the Android R8 mapping file', () => {
  assert.equal(appConfig.version, '2.0.0');
  assert.equal(appConfig.android.versionCode, 12);
  assert.deepEqual(easConfig.build.production.buildArtifactPaths, [
    'android/app/build/outputs/mapping/release/mapping.txt',
  ]);
});

test('enables minification and resource shrinking through Expo configuration', () => {
  const buildProperties = appConfig.plugins.find(
    (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-build-properties',
  );

  assert.deepEqual(buildProperties?.[1]?.android, {
    enableMinifyInReleaseBuilds: true,
    enableShrinkResourcesInReleaseBuilds: true,
  });
  assert.ok(appConfig.plugins.includes('./plugins/withAndroidReleaseBuildConfig.js'));
});

test('adds optimized resource shrinking when the Gradle property is absent', () => {
  const input = [
    { type: 'property', key: 'android.useAndroidX', value: 'true' },
  ];

  assert.deepEqual(ensureOptimizedResourceShrinking(input), [
    { type: 'property', key: 'android.useAndroidX', value: 'true' },
    {
      type: 'property',
      key: optimizedResourceShrinkingKey,
      value: 'true',
    },
  ]);
});

test('keeps exactly one optimized resource shrinking property after repeated runs', () => {
  const input = [
    { type: 'property', key: optimizedResourceShrinkingKey, value: 'false' },
    { type: 'comment', value: 'Keep unrelated Gradle properties.' },
    { type: 'property', key: optimizedResourceShrinkingKey, value: 'false' },
  ];

  const output = ensureOptimizedResourceShrinking(
    ensureOptimizedResourceShrinking(input),
  );

  assert.deepEqual(output, [
    { type: 'property', key: optimizedResourceShrinkingKey, value: 'true' },
    { type: 'comment', value: 'Keep unrelated Gradle properties.' },
  ]);
  assert.equal(
    output.filter(
      (property) =>
        property.type === 'property' &&
        property.key === optimizedResourceShrinkingKey,
    ).length,
    1,
  );
});

test('sets an existing optimized resource shrinking property to true', () => {
  const input = [
    { type: 'property', key: optimizedResourceShrinkingKey, value: 'false' },
  ];

  assert.deepEqual(ensureOptimizedResourceShrinking(input), [
    { type: 'property', key: optimizedResourceShrinkingKey, value: 'true' },
  ]);
});

test('preserves unrelated Gradle properties while enabling optimized shrinking', () => {
  const unrelatedProperty = {
    type: 'property',
    key: 'android.useAndroidX',
    value: 'true',
  };
  const comment = { type: 'comment', value: 'Existing comment.' };

  assert.deepEqual(
    ensureOptimizedResourceShrinking([comment, unrelatedProperty]),
    [
      comment,
      unrelatedProperty,
      { type: 'property', key: optimizedResourceShrinkingKey, value: 'true' },
    ],
  );
});

test('selects Android optimized ProGuard defaults for R8', () => {
  const input = 'proguardFiles getDefaultProguardFile("proguard-android.txt"), "proguard-rules.pro"';

  assert.equal(
    useOptimizedProguardFile(input),
    'proguardFiles getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro"',
  );
});

test('leaves the optimized ProGuard selection unchanged on repeated config', () => {
  const input =
    'proguardFiles getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro"';

  assert.equal(useOptimizedProguardFile(input), input);
});

test('selects Material 1.14.0, which fixes deprecated Android 15 edge-to-edge calls', () => {
  const input = 'dependencies {\n    implementation("com.facebook.react:react-android")\n}';
  const output = addMaterialEdgeToEdgeFix(input);

  assert.equal(
    output,
    'dependencies {\n' +
      '    implementation("com.google.android.material:material:1.14.0")\n' +
      '    implementation("com.facebook.react:react-android")\n' +
      '}',
  );
  assert.equal(addMaterialEdgeToEdgeFix(output), output);
});

test('fails instead of silently accepting an unknown generated Gradle template', () => {
  assert.throws(
    () => useOptimizedProguardFile('proguardFiles "custom-rules.pro"'),
    /Expected one default ProGuard file/,
  );
});
