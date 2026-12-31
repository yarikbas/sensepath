/** Turns recognised speech into what belongs in a field. The words come from the language file. */

/** "Олена крапка Басараб равлик джимейл ком" → "olena.basarab@gmail.com". */
export function spokenEmail(
  text: string,
  words: Record<string, string>,
  letters: Record<string, string>,
): string {
  // The browser ends a phrase with a full stop; a dot that was said is a part of the address.
  const said = text
    .toLocaleLowerCase()
    .trim()
    .replace(/[.!?]+$/, '');
  const latin = [...replaceWords(withDotsApart(said, words), words)].map((c) => letters[c] ?? c);
  return (
    latin
      .join('')
      .replace(/[^a-z0-9@._+-]/g, '')
      // A pause next to "@" is written as a full stop or a dash, and no address has them there.
      .replace(/[.-]*@[.-]*/g, '@')
  );
}

/** "Крапкатест" is "крапка тест": the name of a dot often sticks to the word after it. */
function withDotsApart(text: string, words: Record<string, string>): string {
  return Object.keys(words)
    .filter((word) => words[word] === '.' && word.length > 3)
    .reduce(
      (result, dot) =>
        result.replace(new RegExp(`(?<![\\p{L}\\p{N}])${dot}(?=\\p{L}{2})`, 'giu'), `${dot} `),
      text,
    );
}

/**
 * A password said in parts: letters, words and digits, with "capital" before a part that starts with a capital letter.
 * "велика сонце крапка 5" → "Sontse.5". What the browser adds by itself (capitals, a final full stop) is ignored, so
 * the same words always give the same password.
 */
export function spokenPassword(
  text: string,
  words: Record<string, string>,
  numbers: Record<string, number>,
  letters: Record<string, string>,
  capital: readonly string[],
  letterWords: readonly string[],
): string {
  const said = replaceWords(text.toLocaleLowerCase().replace(/[.,!?]+$/, ''), words);
  let upper = false;
  let password = '';
  for (const word of said.split(/\s+/)) {
    if (capital.includes(word)) {
      upper = true;
      continue;
    }
    // "Велика літера а" is the letter alone.
    if (upper && letterWords.includes(word)) {
      continue;
    }
    const part = Object.hasOwn(numbers, word)
      ? String(numbers[word])
      : [...word]
          .map((c) => letters[c] ?? c)
          .join('')
          .replace(/[^a-z0-9@._+-]/g, '');
    if (part) {
      password += upper ? part[0].toLocaleUpperCase() + part.slice(1) : part;
      upper = false;
    }
  }
  return password;
}

const DECIMAL = /(\S+)\s+(?:кома|крапка|comma|point)\s+(\S+)/iu;

export function spokenNumber(text: string, words: Record<string, number>): number | null {
  // "Одна кома п'ять" is 1.5, not the last of two numbers.
  const [whole, part] = (DECIMAL.exec(text) ?? [])
    .slice(1)
    .map((w) => words[w.toLocaleLowerCase()] ?? Number(w));
  if (Number.isInteger(whole) && Number.isInteger(part)) {
    return Number(`${whole}.${part}`);
  }
  // "1 2" are digits said one by one, "1 000" is a thousand written by the browser.
  const spaced = /(?<!\d)\d(?:\s+\d)+(?!\d)/.exec(text);
  if (spaced) {
    return Number(spaced[0].replace(/\s+/g, ''));
  }
  const digits = /-?\d+(?:[ \u00a0]\d{3})*(?:[.,]\d+)?/.exec(text);
  if (digits) {
    return Number(digits[0].replace(/[ \u00a0]/g, '').replace(',', '.'));
  }
  const known = text
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter((w) => w in words)
    .map((w) => words[w]);
  return known.length > 0 ? together(known) : null;
}

/**
 * "Сто двадцять п'ять" is one number: each part fits under the one before it. Else single digits are read one by one,
 * and anything else is not a number.
 */
function together(parts: number[]): number | null {
  const under = (n: number) => (n >= 100 ? 100 : n >= 20 && n % 10 === 0 ? 10 : 0);
  if (parts.every((part, i) => i === 0 || part < under(parts[i - 1]))) {
    return parts.reduce((sum, part) => sum + part, 0);
  }
  return parts.every((part) => part < 10) ? Number(parts.join('')) : null;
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
    // The browser has already put the mark that was said by its name.
    .replace(/([,.!?:])\1+/g, (marks) => (marks === '...' ? marks : marks[0]))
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
