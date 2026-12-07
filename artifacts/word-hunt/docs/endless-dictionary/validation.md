# Expanded dictionary validation

## Final vocabulary

The generated Endless list contains **45,630 unique words**, all uppercase
ASCII and 3–8 letters. The runtime JSON is **419,100 bytes**, including full
upstream notices. No quota padding or truncation was used.

| Source | Accepted distinct words | Newly contributed in merge order |
|---|---:|---:|
| SCOWL 2020.12.07 | 37,188 | 37,188 |
| ENABLE2K | 40,135 | 3,684 |
| Princeton WordNet 3.0 | 26,388 | 4,757 |
| Existing Daily | 431 | 1 |
| Existing Bonus | 1,553 | 0 |
| **Final distinct union** | | **45,630** |

Accepted counts overlap; the sum of incremental contributions equals the final
union. All 431 previously valid Daily entries are retained. The nine-letter
ADVENTURE is still excluded by the unchanged length restriction. The original
Bonus source file remains untouched; APP, BIO, JUS and KEB do not meet the
supplementary SCOWL corroboration rule for this initial list.

The complete per-source filter-loss counts and checksums are in
`generation-report.json`. The runtime word-string SHA-256 is
`7fe4799597b295f7b429d5dad9d1db00917e3080a5ffa984c64adae70554788c`.

## Actual English benchmark

Command:

```sh
node artifacts/word-hunt/benchmarks/endlessDictionaryBenchmark.cjs 100 --actual
```

Node v24.22.3, Linux x64, 100 samples per operation, deterministic seed
1592594996, 8×8 boards, 24 replacement attempts. Gameplay operations use a warm
reused index; the two cold index measurements below are separate. JSON parsing
and module import are not timed. Replacement fixtures are actual discoverable
words on separately seeded initial boards, prepared outside timing.

| Operation | Mean ms | p95 ms | Max ms |
|---|---:|---:|---:|
| Cold normalized/length index creation | 9.954 | 14.910 | 51.566 |
| Cold complete index, including positional postings | 46.271 | 63.256 | 111.886 |
| Initial board | 18.734 | 22.323 | 87.446 |
| Replacement | 5.538 | 8.166 | 14.155 |
| Full shuffle | 20.855 | 35.482 | 58.816 |
| Word discovery | 0.185 | 0.252 | 0.295 |

Initial boards, replacements and shuffles each succeeded in 100/100 samples;
no dead boards were reported. Initial-board attempts averaged 1 (max 1),
replacement attempts 24 (max 24), shuffle attempts 1.1 (max 3).
These are not directly comparable with the old synthetic fixtures: the input
vocabulary, length distribution, source count and actual cleared paths differ.
They are **not mobile-performance measurements**.

## Existing quality simulation

The existing 100-session × 50-turn simulation now imports the production
Endless dictionary instead of recreating the old Daily-only adapter.
Its turn counts, seed, strategies, recent window and reliability checks remain
unchanged. A failing reliability condition now produces a nonzero process exit.

* 100/100 sessions started; 5,000/5,000 replacements completed.
* Zero initial failures, dead boards, surviving-letter failures, invalid grids,
  generated-word failures or discovery failures.
* Replacement success: 100%.
* Connected: 4,758; partial: 220; fresh: 22; random fallback: 0.
* Generated words in recent history: 0/5,000.
* Mean/p95/max replacement time: 6.143 / 12.486 / 60.439 ms.
* Available distinct placements after replacement: mean 80.75, minimum 38.

This inherited generator-quality simulation selects from all available words,
so it may rediscover earlier words (108 repeated selections in this run).
It does not model the session's once-per-word rejection rule or prove that
every later board has an undiscovered hint. Session history/duplicate behavior
is tested separately and was not changed.

## Tests and preview

* Endless suite: 85 passed, including 16 production vocabulary, generation,
  notice, fingerprint, cache-reuse and integration checks. Reverse-pair and
  all-eight-direction regressions remain active.
* Full mobile app suite: 532 passed, 2 failed. Both protected-file assertions
  also fail against pre-change HEAD: the legacy aggregate gameplay hash and
  the assertion that Android versionCode is 8 (the existing value is 9).
  No assertions were weakened or updated to hide these failures.
* Final content-filter correction restored SPICY and five related ordinary
  forms accidentally caught by a slur-prefix rule. The final production
  vocabulary tests passed, and benchmarks and the full quality simulation
  above were rerun against that final dictionary.
* Mobile TypeScript check and `git diff --check` passed.
* Generator `--check` reproduced the checked-in outputs from pinned archives.
* Expo restarted and the unchanged Endless screen rendered successfully in a
  402×874 web preview. This is a visual smoke check, not a native-device test.
* Existing tooling warnings about the optional DevTools shared library,
  iOS ad configuration and deprecated web styles remain outside this scope.

No dependencies, UI, scoring, rewards, Classic/Time/Daily gameplay, source
Daily/Bonus files, selection-length limits or replacement strategies changed.
No commit or push was performed.

## Files in this change

* `.gitignore`
* `.replitignore`
* `artifacts/word-hunt/data/endless/dictionary.json`
* `artifacts/word-hunt/scripts/generate-endless-dictionary.cjs`
* `artifacts/word-hunt/scripts/endless-dictionary-policy.cjs`
* `artifacts/word-hunt/docs/endless-dictionary/README.md`
* `artifacts/word-hunt/docs/endless-dictionary/generation-report.json`
* `artifacts/word-hunt/docs/endless-dictionary/SCOWL-Copyright.txt`
* `artifacts/word-hunt/docs/endless-dictionary/ENABLE-README.txt`
* `artifacts/word-hunt/docs/endless-dictionary/WordNet-LICENSE.txt`
* `artifacts/word-hunt/docs/endless-dictionary/validation.md`
* `artifacts/word-hunt/game/endlessDictionary.ts`
* `artifacts/word-hunt/game/endlessDictionaryIndex.ts`
* `artifacts/word-hunt/game/endlessInitialBoard.ts`
* `artifacts/word-hunt/game/endlessShuffle.ts`
* `artifacts/word-hunt/benchmarks/endlessDictionaryBenchmark.cjs`
* `artifacts/word-hunt/tests/endlessProductionDictionary.test.cjs`
* `artifacts/word-hunt/tests/endlessControls.test.cjs`
* `artifacts/word-hunt/tests/endlessQualityTest.cjs`
* `artifacts/word-hunt/tests/loadTsModule.cjs`
* `.agents/memory/MEMORY.md`
* `.agents/memory/endless-vocabulary-policy.md`

Downloaded archives and raw timing/test logs are in ignored
`generated-artifacts/endless-dictionary/`, not application runtime files.
