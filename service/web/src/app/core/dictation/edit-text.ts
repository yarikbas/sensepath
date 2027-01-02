import { letterDistance } from './sounds-like';

/** The words of a correction, from the language file. */
export interface EditWords {
  /** "Заміни". */
  replace: string[];
  remove: string[];
  /** "Літеру": what follows is a letter or its place. */
  letter: string[];
  word: string[];
  /** "На": between the old and the new. */
  with: string[];
  /** The place of a letter; -1 is the last one. */
  places: Record<string, number>;
  /** Signs and letters by their names: "крапка", "ігрек". */
  names: Record<string, string>;
}

/**
 * "Заміни першу літеру і на й": the corrected text, false when there is nothing like that in
 * it, or null when the phrase is about something else. An address has only Latin letters (`latin`).
 */
export function replaceSaid(
  value: string,
  said: string,
  words: EditWords,
  latin: Record<string, string> | null,
  alternatives?: { position: number; value: string }[],
): string | false | null {
  const remove = after(said, words.remove);
  if (remove) {
    const [position, ...rest] = remove.split(' ');
    const place = words.places[position];
    if (place && words.letter.includes(rest.join(' '))) {
      const start = at(value, place);
      return start < 0 ? false : value.slice(0, start) + value.slice(start + 1);
    }
    // An address has no words.
    if (place && !latin && words.word.includes(rest.join(' '))) {
      return withoutWord(value, place);
    }
  }
  // Only repair the verb when both a letter marker and a separator constrain the grammar.
  if (latin && words.replace.includes('заміни')) {
    said = said
      .replace(/^замін(?:е|ить|и) (?=.+ (?:літеру|букву) .+на )/u, 'заміни ')
      .replace(/^замінити? 1 (літеру|букву) /u, 'заміни першу $1 ')
      .replace(/^заміни 1 (літеру|букву) /u, 'заміни першу $1 ')
      .replace(/^(заміни|замінити) крапку на ?д[еі]ф[іи][сз]$/u, '$1 крапку на дефіс');
  }
  let rest = after(said, words.replace);
  // A spoken letter and the preposition can be returned as one word.
  if (latin && rest && !rest.includes(' на ') && words.with.includes('на')) {
    rest = rest.replace(/(^| )([^ ]+)на (?=[^ ]+$)/u, (all, space, name) =>
      words.names[name]?.length === 1 ? space + name + ' на ' : all,
    );
  }
  const between = words.with
    .map((word) => ({ word, at: rest?.lastIndexOf(` ${word} `) ?? -1 }))
    .find(({ at }) => at >= 0);
  if (!rest || !between) {
    return null;
  }
  let from = rest.slice(0, between.at);
  // Recover a misheard word marker only when the entire old value was repeated verbatim.
  if (
    !latin &&
    value.length >= 3 &&
    words.word.includes('word') &&
    /^w[a-z]{2,6} /u.test(from) &&
    letterDistance(from.split(' ')[0], 'word') <= 3 &&
    from.split(' ').slice(1).join(' ') === value.toLocaleLowerCase()
  ) {
    from = value;
  }
  const to = rest.slice(between.at + between.word.length + 2);

  const [first] = from.split(' ');
  const place = words.places[first];
  const named = place === undefined ? from : from.slice(first.length).trim();
  const letter = after(named, words.letter);
  const word = after(named, words.word);
  const old = written(letter ?? word ?? named, words, latin);
  let matches = old ? positions(value, old) : [];
  // A word is changed as a whole: "кім" is not a part of "кімната".
  if (!latin && letter === null && old.length > 1) {
    const whole = matches.filter((start) => isWholeWord(value, start, old.length));
    matches = word !== null || whole.length > 0 ? whole : matches;
  }
  const start = old
    ? (matches.at(place === undefined ? 0 : place > 0 ? place - 1 : place) ?? -1)
    : letter === null
      ? -1
      : at(value, place ?? 1);
  if (start < 0) {
    return false;
  }
  const length = old.length || 1;
  const text = written(after(to, words.letter) || to, words, latin);
  if (latin && (letter !== null || old.length === 1) && (text.length !== 1 || /\s/u.test(text)))
    return false;
  const replaceAt = (start: number) => {
    const replaced = value.slice(start, start + length);
    const isCapital = replaced[0] !== replaced[0].toLocaleLowerCase();
    return (
      value.slice(0, start) +
      (isCapital ? text[0].toLocaleUpperCase() + text.slice(1) : text) +
      value.slice(start + length)
    );
  };
  if (alternatives && place === undefined && old.length === 1 && matches.length > 1) {
    for (const index of matches)
      alternatives.push({ position: index + 1, value: replaceAt(index) });
  }
  return replaceAt(start);
}

const WORD = /[\p{L}\p{N}'’ʼ-]+/gu;
const IN_WORD = /[\p{L}\p{N}'’ʼ]/u;

function isWholeWord(value: string, start: number, length: number): boolean {
  return !IN_WORD.test(value[start - 1] ?? '') && !IN_WORD.test(value[start + length] ?? '');
}

/** The text without its word at this place, or false when there is none. */
function withoutWord(value: string, place: number): string | false {
  const found = [...value.matchAll(WORD)].at(place > 0 ? place - 1 : place);
  if (!found) {
    return false;
  }
  return (value.slice(0, found.index) + value.slice(found.index + found[0].length))
    .replace(/ {2,}/g, ' ')
    .replace(/ +([,.!?:;])/g, '$1')
    .replace(/[,:;]+(?=[.!?]|$)/g, '')
    .trim();
}

/** What is left of the phrase after one of these words, or null when it does not start so. */
function after(said: string, starts: string[]): string | null {
  const found = [...starts]
    .sort((a, b) => b.length - a.length)
    .find((start) => said === start || said.startsWith(`${start} `));
  return found === undefined ? null : said.slice(found.length).trim();
}

function written(said: string, words: EditWords, latin: Record<string, string> | null): string {
  const text = words.names[said] ?? said;
  return latin ? [...text].map((char) => latin[char] ?? char).join('') : text;
}

/** All occurrences of the text, ignoring case. */
function positions(value: string, text: string): number[] {
  const [where, what] = [value.toLocaleLowerCase(), text.toLocaleLowerCase()];
  const places: number[] = [];
  for (let i = where.indexOf(what); i >= 0; i = where.indexOf(what, i + 1)) {
    places.push(i);
  }
  return places;
}

function at(value: string, place: number): number {
  const index = place > 0 ? place - 1 : value.length + place;
  return index < value.length ? index : -1;
}
