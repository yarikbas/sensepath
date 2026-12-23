/** Turns recognised speech into what belongs in a field. The words come from the language file. */

/** "Олена крапка Басараб равлик джимейл ком" → "olena.basarab@gmail.com". */
export function spokenEmail(
  text: string,
  words: Record<string, string>,
  letters: Record<string, string>,
): string {
  const latin = [...replaceWords(text.toLocaleLowerCase(), words)].map((c) => letters[c] ?? c);
  return latin
    .join('')
    .replace(/[^a-z0-9@._+-]/g, '')
    .replace(/\.+$/, '');
}

export function spokenNumber(text: string, words: Record<string, number>): number | null {
  const digits = /-?\d+(?:[.,]\d+)?/.exec(text);
  if (digits) {
    return Number(digits[0].replace(',', '.'));
  }
  const known = text
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter((w) => w in words)
    .map((w) => words[w]);
  return known.length > 0 ? known.reduce((sum, n) => sum + n, 0) : null;
}

/** Adds a dictated phrase to the text of a field; `multiline` is a text of several sentences. */
export function addText(
  before: string,
  phrase: string,
  marks: Record<string, string>,
  multiline: boolean,
): string {
  // Edge ends every phrase with a full stop; a name does not need it.
  const said = multiline ? phrase.trim() : phrase.trim().replace(/\.$/, '');
  const text = `${before} ${replaceWords(said, marks)}`
    .replace(/[ \t]+([,.!?:;\n])/g, '$1')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim();
  return (multiline ? text : text.replace(/\n/g, ' ')).replace(
    multiline ? /(^|[.!?]\s+|\n)(\p{Ll})/gu : /^()(\p{Ll})/u,
    (_, start: string, letter: string) => start + letter.toLocaleUpperCase(),
  );
}

/** Whole words only; the longest phrase wins. `\b` does not know Cyrillic letters. */
function replaceWords(text: string, words: Record<string, string>): string {
  return Object.keys(words)
    .sort((a, b) => b.length - a.length)
    .reduce(
      (result, word) =>
        result.replace(
          new RegExp(`(?<![\\p{L}\\p{N}])${word}(?![\\p{L}\\p{N}])`, 'giu'),
          () => words[word],
        ),
      text,
    );
}
