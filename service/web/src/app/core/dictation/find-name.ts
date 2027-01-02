import { normalizeTranscript } from '../voice/voice-command-matcher';
import { sameWord } from '../things/same-word';
import { letterDistance } from './sounds-like';

/** Ukrainian words change their endings: "чашку" must find "Чашка". */
const ENDING = 2;
const SHORTEST_STEM = 4;

/** Indexes of the names that fit what was said best; several when it is not clear which one. */
export function findNames(said: string, names: readonly string[]): number[] {
  const wanted = normalizeTranscript(said);
  if (!wanted) {
    return [];
  }
  const all = names.map((name) => normalizeTranscript(name));
  const together = wanted.replaceAll(' ', '');
  const words = wanted.split(' ');
  const stems = wanted.split(' ').map(stem);
  const rules: ((name: string) => boolean)[] = [
    (name) => name === wanted,
    (name) => name.startsWith(`${wanted} `),
    (name) => ` ${name} `.includes(` ${wanted} `),
    // "Речі в дома" is "Речі вдома".
    (name) => name.replaceAll(' ', '') === together,
    (name) => stems.every((s) => name.split(' ').some((word) => isForm(word, s))),
    (name) => words.every((w) => name.split(' ').some((word) => sameWord(word, w))),
  ];
  for (const fits of rules) {
    const found = all.flatMap((name, i) => (fits(name) ? [i] : []));
    if (found.length > 0) {
      return found;
    }
  }
  return [];
}

/** How much closer the best name has to be than the next one. */
const LEAD = 0.1;
const SHORTEST_NAME = 4;

/**
 * The index of the name with the most letters in common with what was heard ("замонтажити
 * конфігурацію" is "завантажити конфігурацію"), or -1. It is a guess, so the person is asked.
 */
export function closestName(said: string, names: readonly string[], likeness: number): number {
  const letters = (text: string) => normalizeTranscript(text).replaceAll(' ', '');
  const heard = letters(said);
  const [best, next] = names
    .map((name, index) => {
      const own = letters(name);
      const longest = Math.max(heard.length, own.length);
      const score = own.length < SHORTEST_NAME ? 0 : 1 - letterDistance(heard, own) / longest;
      return { index, score };
    })
    .sort((a, b) => b.score - a.score);
  return best && best.score >= likeness && best.score - (next?.score ?? 0) >= LEAD
    ? best.index
    : -1;
}

function stem(word: string): string {
  return word.length <= SHORTEST_STEM
    ? word
    : word.slice(0, Math.max(SHORTEST_STEM, word.length - ENDING));
}

function isForm(word: string, start: string): boolean {
  return start.length < SHORTEST_STEM ? word === start : word.startsWith(start);
}
