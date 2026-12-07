# Endless Hunt production vocabulary

This is an Endless-only offline dictionary. Daily and bonus source files are
unchanged. The generated JSON contains a sorted newline-delimited word string
and the complete upstream copyright/license texts. Keeping notices in that same
runtime JSON retains them in native and web bundles, not only in this source
checkout. No dictionary network requests happen during gameplay.

## Sources and commercial redistribution

The exact download URLs, SHA-256 archive checksums, local source checksums, and
versions are in `generation-report.json`. Downloads are pinned and the generator
fails on a checksum mismatch. A repository's license alone was not used as
evidence for a dataset license.

* **SCOWL 2020.12.07**, primary source. Obtained from the official release archive
  linked by <https://wordlist.aspell.net/other>. Its actual `Copyright` file
  permits use, modification, distribution and sale with notices retained.
  `SCOWL-Copyright.txt` preserves the complete file, including underlying
  WordNet, VarCon and Ispell notices. Our word selection, filtering,
  deduplication and uppercase conversion are modifications of the original
  lists. This is deliberately a pinned SCOWLv1 release, not the changing ESDB
  branch. The upstream word-list categories, inflections and variant distinctions
  make this release suitable for a reproducible initial production list.
* **ENABLE2K**, archive dated 2000-04-14, supplementary source. The exact
  `other/enable2k.zip` maintained in SCOWL's pinned source tree was downloaded.
  Its own `README` explicitly places **WORD.LST** in the public domain, permits
  game incorporation, asks for source credit and prohibits restricting
  redistribution of that list portion. Credit: **M. Cooper and Alan Beale**.
  `ENABLE-README.txt` preserves that actual dataset notice. No proprietary TWL,
  OSPD or game-branded dictionary was imported.
* **Princeton WordNet 3.0 (2006)**, supplementary source, official database
  archive. Its separate official `LICENSE` permits use, modification and
  redistribution for any purpose without fees/royalties, with copyright and
  disclaimers on all copies and no use of Princeton's name in advertising.
  `WordNet-LICENSE.txt` is the full text. Acknowledgement:
  **WordNet 3.0, Princeton University**, <https://wordnet.princeton.edu/>.
  This is acknowledgement, not endorsement or advertising.
* **Existing local Daily and bonus lists** provide additional candidates under
  the application's existing provenance. Their exact input fingerprints are
  recorded; neither source file is generated or modified here.

The derived vocabulary and required notices remain redistributable under the
applicable source terms. The dictionary does not impose new proprietary
restrictions on ENABLE's public-domain word-list portion.

## Selection and quality policy

1. Read only SCOWL `*-words.*` ordinary-vocabulary files for English, American,
   British, British `-ize`, and their level-1 spelling variants. Never read its
   proper-name, uppercase, abbreviation, contraction or special/jargon lists.
2. Primary entries: SCOWL through size **55**. Supplement ENABLE entries only
   when independently present in those SCOWL ordinary-word categories through
   **60**. Supplement WordNet entries only when also attested by ENABLE and the
   SCOWL ordinary-word categories through **70**. These are quality tiers, not
   word-count targets or raw frequency cutoffs. Uncommon attested words such as
   AXOLOTL, OROTUND, TESSERA and QUIXOTIC remain accepted.
3. Read original-case WordNet lemmas from `data.noun`, `data.verb`, `data.adj`
   and `data.adv`, not its case-folded indexes. Exclude names and acronyms
   before uppercasing. Require original lowercase ASCII from external sources.
4. Preserve source-attested plurals, tenses, participles and comparisons, not
   blindly generated suffix forms. Do not transliterate accents, strip
   punctuation to invent new tokens, or accept multiword phrases.
5. Apply SCOWL's four offensive/profane lists and the versioned policy in
   `scripts/endless-dictionary-policy.cjs`. WordNet usage warnings exclude
   lemmas only when no unflagged sense exists; otherwise everyday homonyms
   such as COMMON, BOY, TOOL and QUEEN would be removed incorrectly. Explicit
   exclusions override neutral senses for slurs, profanity and specified mature
   content. Root exclusions cover source-attested inflections only.
6. Local Daily entries of valid length are preserved. Bonus candidates require
   corroboration in the ordinary-word SCOWL categories. All sources pass the
   same character, 3–8-letter and content filters.
7. Uppercase, deduplicate, and sort the result. Never pad or truncate to a quota.

Words that are also names, such as ROSE, MARK, MAY and BILL, remain valid in
their ordinary English senses; proper-name-only vocabulary is excluded.
Established loanwords attested as English remain valid. No word-list filter
can guarantee that every spelling has no offensive secondary meaning in every
dialect. This is an explicit, reproducible safety policy, not a claim of
exhaustive human review of every sense. Further content corrections should be
made in the policy and regenerated, never patched into the generated JSON.

## Reproduction

From the workspace root, using existing Node/TypeScript plus system `curl`,
`tar` and `unzip` (no new package dependencies):

```sh
node artifacts/word-hunt/scripts/generate-endless-dictionary.cjs
node artifacts/word-hunt/scripts/generate-endless-dictionary.cjs --check
node --test artifacts/word-hunt/tests/endless*.test.cjs
node artifacts/word-hunt/benchmarks/endlessDictionaryBenchmark.cjs 100 --actual
node artifacts/word-hunt/tests/endlessQualityTest.cjs
```

The first run downloads verified source archives into the ignored
`generated-artifacts/endless-dictionary` cache. Later runs, including `--check`,
work offline with that cache. Missing cache entries require a network download;
gameplay never does. Archives are read by exact member name, not extracted over
the workspace. Generated dictionaries, reports and license notices are retained
as source; downloaded archives and timing logs are neither committed nor deployed.

`generation-report.json` records each source's inspected count, character/case
loss, length loss, corroboration loss, content loss, accepted count, incremental
contribution and cumulative unique count. Contributions depend on the documented
SCOWL → ENABLE → WordNet → Daily → Bonus merge order; accepted-source counts
overlap and must not be summed as distinct words.

## Runtime index and validation

`game/endlessDictionary.ts` creates the canonical cached index at module load
and exposes its normalized set. That set and the index's word array are aliases
for the same cached index. Position postings remain lazy and are built once on
the first constrained lookup. Initial boards and shuffles reuse that index;
recent words are exclusions, not newly normalized subset dictionaries.
The screen already passes that same set to initial boards, hints, selection,
replacement and shuffle. Reverse-pair recognition and existing strategies are
preserved; scoring, restrictions and UI are unchanged.

The actual-English benchmark extends the existing harness. It measures new
normalized indexes and full positional-index creation separately, then measures
warm gameplay operations over seeded boards. JSON parsing/import is outside
timing. Replacements clear actual discoverable word paths, prepared outside
timing. It reports mean/p95/max, attempts, success and dead-board counts.
The unchanged synthetic mode remains available without `--actual`.

All timings are **Node/Linux workspace measurements**, not Android, Hermes,
iOS, browser responsiveness, memory-use guarantees or evidence of mobile
frame rates. Real-device profiling remains separate.
