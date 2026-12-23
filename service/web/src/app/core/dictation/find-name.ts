import { normalizeTranscript } from '../voice/voice-command-matcher';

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
  const stems = wanted.split(' ').map(stem);
  const rules: ((name: string) => boolean)[] = [
    (name) => name === wanted,
    (name) => name.startsWith(`${wanted} `),
    (name) => ` ${name} `.includes(` ${wanted} `),
    (name) => stems.every((s) => name.split(' ').some((word) => isForm(word, s))),
  ];
  for (const fits of rules) {
    const found = all.flatMap((name, i) => (fits(name) ? [i] : []));
    if (found.length > 0) {
      return found;
    }
  }
  return [];
}

function stem(word: string): string {
  return word.length <= SHORTEST_STEM
    ? word
    : word.slice(0, Math.max(SHORTEST_STEM, word.length - ENDING));
}

function isForm(word: string, start: string): boolean {
  return start.length < SHORTEST_STEM ? word === start : word.startsWith(start);
}
