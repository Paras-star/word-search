const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const policy = require('./endless-dictionary-policy.cjs');

const ROOT = path.resolve(__dirname, '..');
const CACHE = path.resolve(ROOT, '../../generated-artifacts/endless-dictionary');
const OUTPUT = path.join(ROOT, 'data/endless');
const DOCS = path.join(ROOT, 'docs/endless-dictionary');
const SOURCES = [
  {
    id: 'scowl', version: '2020.12.07', file: 'scowl-2020.12.07.tar.gz',
    url: 'https://downloads.sourceforge.net/wordlist/scowl-2020.12.07.tar.gz',
    sha256: '5587667caa20c4891390c2d42dbb4d5c4c3f41bee77af1457ece3ba23fb859cc',
  },
  {
    id: 'enable', version: 'ENABLE2K, archive dated 2000-04-14',
    file: 'enable2k.zip',
    url: 'https://raw.githubusercontent.com/en-wl/wordlist/b22230cc5250887737fdefe9ca4c9d9d01230eaa/other/enable2k.zip',
    sha256: '44e2dd5c16c14336e8d4075a2f625af55a47cbb8b9f9ebcb7fcc3b5b1e1f0e5e',
  },
  {
    id: 'wordnet', version: 'Princeton WordNet 3.0 (2006)',
    file: 'WNdb-3.0.tar.gz',
    url: 'https://wordnetcode.princeton.edu/3.0/WNdb-3.0.tar.gz',
    sha256: '658b1ba191f5f98c2e9bae3e25c186013158f30ef779f191d2a44e5d25046dc8',
  },
  {
    id: 'wordnet-license', version: 'WordNet Release 3.0',
    file: 'WordNet-3.0-LICENSE.txt',
    url: 'https://wordnetcode.princeton.edu/3.0/LICENSE',
    sha256: '7731175a77952e259390b496fab905e57118b8d19ad3a8383c67eee724ff443f',
  },
];
const sha = value => createHash('sha256').update(value).digest('hex');
const lines = text => text.split(/\r?\n/).filter(Boolean);
const read = (command, args) => execFileSync(command, args, {
  maxBuffer: 64 * 1024 * 1024,
}).toString('latin1');

function obtain(source) {
  fs.mkdirSync(CACHE, { recursive: true });
  const file = path.join(CACHE, source.file);
  if (!fs.existsSync(file)) {
    const temporary = `${file}.download`;
    execFileSync('curl', [
      '--fail', '--location', '--retry', '2', '--max-time', '120',
      source.url, '--output', temporary,
    ], { stdio: 'inherit' });
    if (sha(fs.readFileSync(temporary)) !== source.sha256) {
      fs.rmSync(temporary);
      throw new Error(`Checksum mismatch: ${source.id}`);
    }
    fs.renameSync(temporary, file);
  }
  if (sha(fs.readFileSync(file)) !== source.sha256) {
    throw new Error(`Cached source checksum mismatch: ${source.id}`);
  }
  return file;
}

function buildInputs(files) {
  const prefix = 'scowl-2020.12.07/';
  const members = lines(read('tar', ['-tzf', files.scowl]));
  const extract = member => read('tar', ['-xOf', files.scowl, member]);
  const levels = new Map();
  for (const member of members) {
    const match = member.match(/\/final\/(.+)-words\.(\d+)$/);
    if (!match || !policy.categories.includes(match[1])) continue;
    const level = Number(match[2]);
    if (level > policy.scowlSupplementLevel) continue;
    for (const word of lines(extract(member))) {
      levels.set(word, Math.min(levels.get(word) ?? Infinity, level));
    }
  }
  const taboo = new Set(policy.excludedWords);
  for (const name of ['offensive.1', 'offensive.2', 'profane.1', 'profane.3']) {
    for (const word of lines(extract(`${prefix}misc/${name}`))) {
      taboo.add(word.trim().toLowerCase());
    }
  }
  const enable = lines(read('unzip', ['-p', files.enable, 'WORD.LST']));
  const wordnet = new Set();
  const flaggedWordnet = new Set();
  const ordinaryWordnet = new Set();
  for (const pos of ['noun', 'verb', 'adj', 'adv']) {
    const text = read('tar', ['-xOf', files.wordnet, `dict/data.${pos}`]);
    for (const line of lines(text)) {
      if (!/^\d{8} /.test(line)) continue;
      const [record, gloss = ''] = line.split('|');
      const fields = record.trim().split(/\s+/);
      const count = parseInt(fields[3], 16);
      const flagged = /\b(offensive|derogatory|disparaging|obscene|vulgar|slur)\b/i
        .test(gloss);
      for (let index = 0; index < count; index += 1) {
        const word = fields[4 + index * 2].replace(/\([a-z]+\)$/, '');
        // Retain original case until filtering: WordNet indexes alone fold
        // proper names to lowercase and are not sufficient for this purpose.
        wordnet.add(word);
        if (flagged) flaggedWordnet.add(word.toLowerCase());
        else ordinaryWordnet.add(word.toLowerCase());
      }
    }
  }
  // Polysemous everyday words (COMMON, BOY, TOOL, QUEEN, etc.) must not be
  // removed solely because one separate sense has a usage warning.
  for (const word of flaggedWordnet) {
    if (!ordinaryWordnet.has(word)) taboo.add(word);
  }
  const load = require('../tests/loadTsModule.cjs')(ROOT);
  const { DAILY_WORDS } = load('data/dailyWords.ts');
  const { BONUS_WORDS } = load('data/bonusWords.ts');
  const notices = {
    scowl: extract(`${prefix}Copyright`),
    enable: read('unzip', ['-p', files.enable, 'README']),
    wordnet: fs.readFileSync(files['wordnet-license'], 'utf8'),
  };
  return { levels, taboo, enable, wordnet, DAILY_WORDS, BONUS_WORDS, notices };
}

function excluded(word, taboo) {
  if (taboo.has(word)) return true;
  const suffix = /^(?:s|es|ed|er|ers|est|ing|y|ies|ged|ging|ier|iest)?$/;
  return policy.excludedRoots.some(root =>
    word.startsWith(root) && suffix.test(word.slice(root.length)),
  );
}

function generate(inputs) {
  const { levels, taboo, enable, wordnet, DAILY_WORDS, BONUS_WORDS } = inputs;
  const enableSet = new Set(enable);
  const sourceInputs = [
    ['SCOWL', [...levels].filter(([, level]) =>
      level <= policy.scowlPrimaryLevel).map(([word]) => word)],
    ['ENABLE', enable],
    ['WordNet', [...wordnet]],
    ['Daily', DAILY_WORDS],
    ['Bonus', [...BONUS_WORDS]],
  ];
  const result = new Set();
  const breakdown = [];
  for (const [name, entries] of sourceInputs) {
    const stats = {
      source: name, entries: entries.length, invalidCaseOrCharacters: 0,
      outsideLength: 0, notCorroborated: 0, unsuitable: 0,
      acceptedOccurrences: 0, acceptedUnique: 0, newlyContributed: 0,
    };
    const accepted = new Set();
    for (const raw of entries) {
      // Existing local lists use uppercase by convention, external lists must
      // already be lowercase ordinary vocabulary, never names folded to words.
      const word = name === 'Daily' || name === 'Bonus'
        ? raw.trim().toLowerCase() : raw;
      if (!/^[a-z]+$/.test(word)) {
        stats.invalidCaseOrCharacters += 1;
      } else if (word.length < 3 || word.length > 8) {
        stats.outsideLength += 1;
      } else if (
        (name === 'ENABLE' && (levels.get(word) ?? Infinity) >
          policy.enableCorroborationLevel) ||
        (name === 'WordNet' && (
          (levels.get(word) ?? Infinity) > policy.scowlSupplementLevel ||
          !enableSet.has(word))) ||
        (name === 'Bonus' && !levels.has(word))
      ) {
        stats.notCorroborated += 1;
      } else if (excluded(word, taboo)) {
        stats.unsuitable += 1;
      } else {
        stats.acceptedOccurrences += 1;
        accepted.add(word.toUpperCase());
      }
    }
    stats.acceptedUnique = accepted.size;
    for (const word of accepted) {
      if (!result.has(word)) stats.newlyContributed += 1;
      result.add(word);
    }
    stats.cumulativeUnique = result.size;
    breakdown.push(stats);
  }
  return { words: [...result].sort(), breakdown };
}

function main() {
  const check = process.argv.includes('--check');
  const files = Object.fromEntries(SOURCES.map(source =>
    [source.id, obtain(source)]));
  const inputs = buildInputs(files);
  const { words, breakdown } = generate(inputs);
  const notices = [
    'Word Hunt Endless dictionary: filtered, deduplicated, uppercased derivative.',
    'SCOWL: Kevin Atkinson and credited contributors. Modified word-list selection.',
    inputs.notices.scowl,
    'ENABLE2K: M. Cooper and Alan Beale. WORD.LST remains freely redistributable.',
    inputs.notices.enable,
    'Princeton WordNet 3.0: https://wordnet.princeton.edu/ (acknowledgement, not endorsement).',
    inputs.notices.wordnet,
  ].join('\n\n');
  const payload = `${JSON.stringify({ words: words.join('\n'), notices })}\n`;
  const report = {
    policy: {
      ...policy,
      selection: 'SCOWL <=55; ENABLE corroborated by SCOWL <=60; WordNet corroborated by ENABLE and SCOWL <=70; local Bonus corroborated by SCOWL <=70.',
      normalization: 'External lowercase ASCII only; local uppercase allowed; 3–8 letters; no stemming, transliteration, or invented forms.',
      content: 'All four SCOWL taboo lists, WordNet lemmas with only flagged glosses (preserving neutral homonyms), and explicit policy exclusions; exact spellings and attested root inflections.',
    },
    sources: SOURCES,
    localSources: ['data/dailyWords.ts', 'data/bonusWords.ts'].map(file => ({
      file, sha256: sha(fs.readFileSync(path.join(ROOT, file))),
    })),
    breakdown,
    finalCount: words.length,
    wordsSha256: sha(words.join('\n')),
    runtimeBytes: Buffer.byteLength(payload),
    lengthCounts: Object.fromEntries([3, 4, 5, 6, 7, 8].map(length =>
      [length, words.filter(word => word.length === length).length])),
  };
  const outputs = [
    [path.join(OUTPUT, 'dictionary.json'), payload],
    [path.join(DOCS, 'generation-report.json'), `${JSON.stringify(report, null, 2)}\n`],
    [path.join(DOCS, 'SCOWL-Copyright.txt'), inputs.notices.scowl],
    [path.join(DOCS, 'ENABLE-README.txt'), inputs.notices.enable],
    [path.join(DOCS, 'WordNet-LICENSE.txt'), inputs.notices.wordnet],
  ];
  for (const [file, content] of outputs) {
    if (check) {
      if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== content) {
        throw new Error(`Generated output differs: ${path.relative(ROOT, file)}`);
      }
    } else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    }
  }
  console.log(JSON.stringify({ mode: check ? 'check' : 'generate', ...report }, null, 2));
}

module.exports = { excluded, generate };
if (require.main === module) main();
