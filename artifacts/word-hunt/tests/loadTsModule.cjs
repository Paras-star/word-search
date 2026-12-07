const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

module.exports = function createTsLoader(root) {
  const cache = new Map();

  function load(relativePath) {
    const fullPath = path.resolve(root, relativePath);
    if (cache.has(fullPath)) return cache.get(fullPath).exports;
    if (fullPath.endsWith('.json')) {
      const value = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      const exports = { ...value, default: value };
      cache.set(fullPath, { exports });
      return exports;
    }

    const source = fs.readFileSync(fullPath, 'utf8');
    const compiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
      },
    }).outputText;
    const module = { exports: {} };
    cache.set(fullPath, module);

    new Function('require', 'module', 'exports', compiled)(
      name => {
        if (!name.startsWith('.')) return require(name);

        const dependencyPath = path.resolve(
          path.dirname(fullPath),
          /\.(ts|json)$/.test(name) ? name : `${name}.ts`,
        );

        return load(path.relative(root, dependencyPath));
      },
      module,
      module.exports,
    );

    return module.exports;
  }

  return load;
};
