import dictionary from '../data/endless/dictionary.json';
import { getEndlessDictionaryIndex } from './endlessDictionaryIndex';

// Bundled data includes the complete upstream notices, including in native
// builds. No network, source-dictionary imports, or per-screen normalization.
export const ENDLESS_DICTIONARY_INDEX =
  getEndlessDictionaryIndex(dictionary.words.split('\n'));
export const ENDLESS_DICTIONARY = ENDLESS_DICTIONARY_INDEX.wordsSet;
export const ENDLESS_DICTIONARY_NOTICES = dictionary.notices;
