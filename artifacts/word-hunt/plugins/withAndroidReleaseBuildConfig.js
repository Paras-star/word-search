const { withAppBuildGradle, withGradleProperties } = require('expo/config-plugins');

const materialDependency =
  'implementation("com.google.android.material:material:1.14.0")';
const optimizedResourceShrinkingProperty = {
  type: 'property',
  key: 'android.r8.optimizedResourceShrinking',
  value: 'true',
};

function ensureOptimizedResourceShrinking(contents) {
  let hasProperty = false;

  const normalizedContents = contents.flatMap((property) => {
    if (
      property.type !== 'property' ||
      property.key !== optimizedResourceShrinkingProperty.key
    ) {
      return [property];
    }

    if (hasProperty) return [];
    hasProperty = true;

    return [{ ...property, value: optimizedResourceShrinkingProperty.value }];
  });

  if (!hasProperty) {
    normalizedContents.push({ ...optimizedResourceShrinkingProperty });
  }

  return normalizedContents;
}

function useOptimizedProguardFile(contents) {
  const optimizedFile =
    /getDefaultProguardFile\(\s*["']proguard-android-optimize\.txt["']\s*\)/;
  if (optimizedFile.test(contents)) return contents;

  const legacyFile =
    /getDefaultProguardFile\(\s*["']proguard-android\.txt["']\s*\)/g;
  const matches = contents.match(legacyFile) ?? [];
  if (matches.length !== 1) {
    throw new Error(
      `Expected one default ProGuard file in the generated Android app build.gradle, found ${matches.length}.`,
    );
  }

  return contents.replace(
    legacyFile,
    'getDefaultProguardFile("proguard-android-optimize.txt")',
  );
}

function addMaterialEdgeToEdgeFix(contents) {
  if (contents.includes(materialDependency)) return contents;

  const dependencyBlocks = contents.match(/^dependencies[ \t]*\{[ \t]*$/gm) ?? [];
  if (dependencyBlocks.length !== 1) {
    throw new Error(
      `Expected one dependencies block in the generated Android app build.gradle, found ${dependencyBlocks.length}.`,
    );
  }

  return contents.replace(
    /^dependencies[ \t]*\{[ \t]*$/m,
    (block) => `${block}\n    ${materialDependency}`,
  );
}

function withAndroidReleaseBuildConfig(config) {
  config = withGradleProperties(config, (config) => {
    config.modResults = ensureOptimizedResourceShrinking(config.modResults);
    return config;
  });

  return withAppBuildGradle(config, (config) => {
    const optimizedContents = useOptimizedProguardFile(
      config.modResults.contents,
    );
    config.modResults.contents = addMaterialEdgeToEdgeFix(optimizedContents);
    return config;
  });
}

module.exports = withAndroidReleaseBuildConfig;
module.exports.ensureOptimizedResourceShrinking =
  ensureOptimizedResourceShrinking;
module.exports.useOptimizedProguardFile = useOptimizedProguardFile;
module.exports.addMaterialEdgeToEdgeFix = addMaterialEdgeToEdgeFix;
