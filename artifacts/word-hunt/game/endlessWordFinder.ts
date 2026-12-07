import { getEndlessDictionaryIndex } from "./endlessDictionaryIndex";

export type EndlessCell = {
  row: number;
  col: number;
};

export type FoundEndlessWord = {
  word: string;
  cells: EndlessCell[];
};

const DIRECTIONS: EndlessCell[] = [
  { row: 0, col: 1 },
  { row: 1, col: 0 },
  { row: 1, col: 1 },
  { row: 1, col: -1 },
];

export function findEndlessWords(
  grid: string[][],
  dictionary: ReadonlySet<string>,
  minLength = 3,
): FoundEndlessWord[] {
  if (!grid.length || !grid[0]?.length || minLength < 1) {
    return [];
  }

  const rows = grid.length;
  const cols = grid[0].length;

  if (grid.some((row) => row.length !== cols)) {
    throw new Error("Endless Hunt grid must be rectangular.");
  }

  const dictionaryIndex = getEndlessDictionaryIndex(dictionary);
  const foundWords: FoundEndlessWord[] = [];

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      for (const direction of DIRECTIONS) {
        let letters = "";
        const cells: EndlessCell[] = [];

        let currentRow = row;
        let currentCol = col;

        while (
          currentRow >= 0 &&
          currentRow < rows &&
          currentCol >= 0 &&
          currentCol < cols
        ) {
          const letter = grid[currentRow][currentCol];

          if (!/^[A-Z]$/.test(letter)) break;

          letters += letter;
          cells.push({ row: currentRow, col: currentCol });

          if (letters.length >= minLength) {
            const reversed = letters.split("").reverse().join("");

            if (dictionaryIndex.wordsSet.has(letters)) {
              foundWords.push({
                word: letters,
                cells: [...cells],
              });
            }

            if (
              reversed !== letters &&
              dictionaryIndex.wordsSet.has(reversed)
            ) {
              foundWords.push({
                word: reversed,
                cells: [...cells].reverse(),
              });
            }
          }

          currentRow += direction.row;
          currentCol += direction.col;
        }
      }
    }
  }

  return foundWords;
}
