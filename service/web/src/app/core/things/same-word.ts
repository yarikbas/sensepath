/** What the end of a Ukrainian word changes to in its forms; and of an English plural. */
const ENDINGS = [
  ...['а', 'я', 'у', 'ю', 'и', 'і', 'ї', 'о', 'е', 'є', 'ь', 'й'],
  ...['ом', 'ем', 'єм', 'ам', 'ям', 'ою', 'ею', 'єю', 'ами', 'ями', 'ах', 'ях'],
  ...['ів', 'їв', 'ей', 'ові', 'еві', 'єві'],
  ...['ий', 'ій', 'ої', 'ію', 'ією', 'им', 'ім', 'їм', 'ими', 'іми', 'їми', 'их', 'іх', 'їх'],
  ...['ого', 'ому', 'ьому'],
  ...['s', 'es'],
];
/** A vowel that only some forms have: "чашок" and "чашка", "гаманець" and "гаманця". */
const FLEETING: readonly (readonly [string, string])[] = [
  ['ок', 'к'],
  ['ек', 'к'],
  ['єк', 'йк'],
  ['ець', 'ц'],
  ['ер', 'р'],
  ['он', 'н'],
];
/** The consonant before "і" of the dative: "чашка" and "чашці", "книга" and "книзі". */
const SOFTENED: readonly (readonly [string, string])[] = [
  ['ці', 'к'],
  ['зі', 'г'],
  ['сі', 'х'],
];
const LEAST = 2;

/** Two forms of one word. Their stems are compared, so it works without a dictionary. */
export function sameWord(a: string, b: string): boolean {
  if (a === b) {
    return true;
  }
  const others = stems(b);
  return [...stems(a)].some((stem) => others.has(stem));
}

/** Without a dictionary a word may have more than one stem. */
function stems(word: string): Set<string> {
  const found = new Set<string>();
  const add = (stem: string) => {
    if (stem.length >= LEAST) {
      found.add(stem);
    }
  };
  const replace = (rules: typeof FLEETING) => {
    for (const [end, to] of rules) {
      if (word.endsWith(end)) {
        add(word.slice(0, -end.length) + to);
      }
    }
  };
  add(word);
  for (const end of ENDINGS) {
    if (word.endsWith(end)) {
      add(word.slice(0, -end.length));
    }
  }
  replace(FLEETING);
  replace(SOFTENED);
  // A "парасолька" is the same thing as a "парасоля"; a "мишка" is not a "миша".
  for (const stem of [...found]) {
    if (stem.endsWith('ьк')) {
      add(stem.slice(0, -2));
    }
  }
  return found;
}
