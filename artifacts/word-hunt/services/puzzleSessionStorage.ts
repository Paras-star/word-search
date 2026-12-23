import AsyncStorage from '@react-native-async-storage/async-storage';
import { parsePuzzleSession, validatePuzzleSession, type PuzzleSession, type PuzzleSessionLoadResult } from '@/game/puzzleSession';

export const PUZZLE_SESSION_STORAGE_KEY = '@word-hunt/puzzle-session-v1';

let storageQueue: Promise<void> = Promise.resolve();
let writeVersion = 0;

function enqueue<T>(operation: () => Promise<T>): Promise<T> {
  const next = storageQueue.catch(() => {}).then(operation);
  storageQueue = next.then(() => {}, () => {});
  return next;
}

export function loadPuzzleSession(): Promise<PuzzleSessionLoadResult> {
  return enqueue(async () => {
    try {
      const raw = await AsyncStorage.getItem(PUZZLE_SESSION_STORAGE_KEY);
      if (raw === null) return { status: 'none' };
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return { status: 'invalid', reason: 'The saved puzzle could not be read.' };
      }
      return parsePuzzleSession(parsed);
    } catch {
      return { status: 'error' };
    }
  });
}

export function savePuzzleSession(session: PuzzleSession): Promise<void> {
  if (!validatePuzzleSession(session)) {
    return Promise.reject(new Error('Refusing to save an invalid puzzle session.'));
  }
  const version = ++writeVersion;
  const serialized = JSON.stringify(session);
  return enqueue(async () => {
    if (version !== writeVersion) return;
    await AsyncStorage.setItem(PUZZLE_SESSION_STORAGE_KEY, serialized);
  });
}

export function clearPuzzleSession(): Promise<void> {
  const version = ++writeVersion;
  return enqueue(async () => {
    if (version !== writeVersion) return;
    await AsyncStorage.removeItem(PUZZLE_SESSION_STORAGE_KEY);
  });
}
