export type EndlessLetterConstraint = {
  index: number;
  letter: string;
};

/**
 * A normalized dictionary with reusable length and positional indexes.
 *
 * The positional indexes are built lazily because initial-board and shuffle
 * generation only need normalized words, while replacement generation uses
 * constrained lookups.
 */
export class EndlessDictionaryIndex {
  readonly words: readonly string[];
  readonly wordsByLength: ReadonlyMap<number, readonly string[]>;
  readonly wordsSet: ReadonlySet<string>;

  private positionIndexes:
    | Map<number, Array<Map<string, Set<string>>>>
    | null = null;

  constructor(dictionary: Iterable<string>, maxWordLength = 8) {
    const words = new Set<string>();

    for (const entry of dictionary) {
      if (typeof entry !== "string") continue;

      const word = entry.trim().toUpperCase();
      if (
        word.length >= 3 &&
        word.length <= maxWordLength &&
        /^[A-Z]+$/.test(word)
      ) {
        words.add(word);
      }
    }

    const wordsByLength = new Map<number, string[]>();

    for (const word of words) {
      const group = wordsByLength.get(word.length);
      if (group) {
        group.push(word);
      } else {
        wordsByLength.set(word.length, [word]);
      }
    }

    this.words = [...words];
    this.wordsByLength = wordsByLength;
    this.wordsSet = words;
  }

  forEachMatch(
    length: number,
    constraints: readonly EndlessLetterConstraint[],
    visit: (word: string) => boolean | void,
  ): boolean {
    const words = this.wordsByLength.get(length);
    if (!words) return true;

    let source: Iterable<string> = words;

    if (constraints.length > 0) {
      this.ensurePositionIndexes();
      const positions = this.positionIndexes?.get(length);
      if (!positions) return true;

      let smallestPosting: Set<string> | null = null;

      for (const constraint of constraints) {
        if (
          !Number.isInteger(constraint.index) ||
          constraint.index < 0 ||
          constraint.index >= length ||
          !/^[A-Z]$/.test(constraint.letter)
        ) {
          return true;
        }

        const posting = positions[constraint.index].get(constraint.letter);
        if (!posting) return true;

        if (!smallestPosting || posting.size < smallestPosting.size) {
          smallestPosting = posting;
        }
      }

      source = smallestPosting ?? words;
    }

    for (const word of source) {
      let matches = true;

      for (const constraint of constraints) {
        if (word[constraint.index] !== constraint.letter) {
          matches = false;
          break;
        }
      }

      if (matches && visit(word) === false) return false;
    }

    return true;
  }

  private ensurePositionIndexes(): void {
    if (this.positionIndexes) return;

    const positionIndexes =
      new Map<number, Array<Map<string, Set<string>>>>();

    for (const word of this.words) {
      let positions = positionIndexes.get(word.length);
      if (!positions) {
        positions = Array.from(
          { length: word.length },
          () => new Map<string, Set<string>>(),
        );
        positionIndexes.set(word.length, positions);
      }

      for (let index = 0; index < word.length; index += 1) {
        const letter = word[index];
        let posting = positions[index].get(letter);

        if (!posting) {
          posting = new Set<string>();
          positions[index].set(letter, posting);
        }

        posting.add(word);
      }
    }

    this.positionIndexes = positionIndexes;
  }
}

const indexCache = new WeakMap<object, Map<number, EndlessDictionaryIndex>>();

export function getEndlessDictionaryIndex(
  dictionary: Iterable<string>,
  maxWordLength = 8,
): EndlessDictionaryIndex {
  if (
    typeof dictionary !== "object" ||
    dictionary === null
  ) {
    return new EndlessDictionaryIndex(dictionary, maxWordLength);
  }

  const key = dictionary as object;
  let indexes = indexCache.get(key);

  if (!indexes) {
    indexes = new Map<number, EndlessDictionaryIndex>();
    indexCache.set(key, indexes);
  }

  let index = indexes.get(maxWordLength);
  if (!index) {
    index = new EndlessDictionaryIndex(dictionary, maxWordLength);
    indexes.set(maxWordLength, index);
    // Consumers pass the canonical normalized set back to finders/generators.
    // Alias it to this same instance instead of normalizing/indexing a copy.
    const aliases = new Map([[maxWordLength, index]]);
    indexCache.set(index.wordsSet, aliases);
    indexCache.set(index.words, aliases);
  }

  return index;
}
