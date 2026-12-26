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
  }
  const rest = after(said, words.replace);
  const between = words.with
    .map((word) => ({ word, at: rest?.lastIndexOf(` ${word} `) ?? -1 }))
    .find(({ at }) => at >= 0);
  if (!rest || !between) {
    return null;
  }
  const from = rest.slice(0, between.at);
  const to = rest.slice(between.at + between.word.length + 2);

  const [first] = from.split(' ');
  const place = words.places[first];
  const named = place === undefined ? from : from.slice(first.length).trim();
  const letter = after(named, words.letter);
  const old = written(letter ?? after(named, words.word) ?? named, words, latin);
  const matches = old ? positions(value, old) : [];
  const start = old
    ? (matches.at(place === undefined ? 0 : place > 0 ? place - 1 : place) ?? -1)
    : letter === null
      ? -1
      : at(value, place ?? 1);
  if (start < 0) {
    return false;
  }
  const length = old.length || 1;
  const replaceAt = (start: number) => {
    const replaced = value.slice(start, start + length);
    const isCapital = replaced[0] !== replaced[0].toLocaleLowerCase();
    const text = written(after(to, words.letter) || to, words, latin);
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
