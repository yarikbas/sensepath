/** What is said in a recording (see `keyOf`) → the name of its file. */
export type Clips = ReadonlyMap<string, string>;

/** A part of a phrase: a recording, silence in milliseconds or words without a recording. */
export type Step = { clip: string } | { pause: number } | { text: string };

/** The same as in tools/voice/texts.py, which makes the list of recordings. */
const TOKENS = /\d+|\p{L}+(?:'\p{L}+)*|[%@+]|(?<=[\p{L}\d_])[._/:,-](?=[\p{L}\d_])/gu;
/** Numbers are written as "10 000", with a space that does not break the line. */
const THOUSANDS = /(?<=\d)[\u00a0\u202f](?=\d{3}(?!\d))/g;

const AFTER_SENTENCE_MS = 280;
const AFTER_PART_MS = 120;
/** Longer numbers are codes, and those are said by digits. */
const MOST_DIGITS = 6;

interface Token {
  key: string;
  start: number;
  end: number;
}

/** Finds the longest recordings that make up the text. */
export function stepsOf(text: string, clips: Clips): Step[] {
  const written = text.normalize('NFC').replace(THOUSANDS, '');
  const spelled = letters(written, clips);
  if (spelled) {
    return spelled;
  }
  const tokens = tokensOf(written);
  const letter = tokens.length === 1 ? clips.get(`#${tokens[0].key}`) : undefined;
  if (letter !== undefined) {
    // What somebody types is said letter by letter: "в" is a letter there, not a preposition.
    return [{ clip: letter }];
  }
  const longest = Math.max(1, ...lengths(clips));
  const steps: Step[] = [];
  let unknown: { start: number; end: number } | null = null;
  const endUnknown = () => {
    if (unknown) {
      steps.push({ text: written.slice(unknown.start, unknown.end) });
      unknown = null;
    }
  };

  for (let i = 0; i < tokens.length;) {
    const [names, count] = known(tokens, i, Math.min(longest, tokens.length - i), clips);
    const last = tokens[i + count - 1];
    const gap = written.slice(last.end, tokens[i + count]?.start);
    const pause = i + count < tokens.length ? pauseOf(gap) : 0;
    if (names === null) {
      unknown = { start: (unknown ?? last).start, end: last.end };
      const goesOn =
        i + 1 < tokens.length &&
        known(tokens, i + 1, 1, clips)[0] === null &&
        isLatin(tokens[i + 1].key) === isLatin(last.key);
      if (goesOn && pause < AFTER_SENTENCE_MS) {
        i++;
        continue;
      }
    }
    endUnknown();
    steps.push(...(names ?? []).map((clip) => ({ clip })));
    if (pause > 0) {
      steps.push({ pause });
    }
    i += count;
  }
  return steps;
}

export function isLatin(word: string): boolean {
  return /[a-z]/i.test(word) && !/[а-яіїєґ]/i.test(word);
}

/** A text read letter by letter: "в, о, крапка". There "в" is the name of a letter as well. */
function letters(text: string, clips: Clips): Step[] | null {
  const parts = text.toLowerCase().split(', ');
  const isOne = (part: string) => /^[\p{L}\d]$/u.test(part);
  if (parts.length < 2 || !parts.some(isOne) || !parts.every((p) => isOne(p) || clips.has(p))) {
    return null;
  }
  return parts.flatMap((part, i) => {
    const clip = clips.get(`#${part}`) ?? clips.get(part);
    return [
      ...(i > 0 ? [{ pause: AFTER_PART_MS }] : []),
      clip === undefined ? { text: part } : { clip },
    ];
  });
}

function tokensOf(text: string): Token[] {
  return [...text.toLowerCase().replace(/[’ʼ`]/g, "'").matchAll(TOKENS)].map((found) => ({
    key: found[0],
    start: found.index,
    end: found.index + found[0].length,
  }));
}

/** Recordings from a place in the text and how many tokens they take; null when there are none. */
function known(
  tokens: readonly Token[],
  from: number,
  most: number,
  clips: Clips,
): [string[] | null, number] {
  for (let count = most; count > 0; count--) {
    const clip = clips.get(
      tokens
        .slice(from, from + count)
        .map((t) => t.key)
        .join(' '),
    );
    if (clip !== undefined) {
      return [[clip], count];
    }
  }
  const { key } = tokens[from];
  if (/^\d/.test(key)) {
    const names = numberParts(key).map((part) => clips.get(part));
    return [names.every((name) => name !== undefined) ? names : null, 1];
  }
  if (/^[^\p{L}]/u.test(key)) {
    const near = (tokens[from - 1]?.key ?? '') + (tokens[from + 1]?.key ?? '');
    const isNamed = key === ',' ? /^\d+$/.test(near) : key !== ':' && !/[а-яіїєґ]/.test(near);
    const name = isNamed ? clips.get(`#${key}`) : undefined;
    return [name === undefined ? [] : [name], 1];
  }
  return [null, 1];
}

function numberParts(digits: string): string[] {
  if (digits.length > MOST_DIGITS || (digits.length > 1 && digits.startsWith('0'))) {
    return [...digits];
  }
  const value = Number(digits);
  const thousands = Math.floor(value / 1000);
  const parts = thousands >= 10 ? [...numberParts(String(thousands)), '#тисяч'] : [];
  if (thousands > 0 && thousands < 10) {
    parts.push(String(thousands * 1000));
  }
  const hundreds = Math.floor((value % 1000) / 100) * 100;
  if (hundreds > 0) {
    parts.push(String(hundreds));
  }
  if (value % 100 > 0 || value === 0) {
    parts.push(String(value % 100));
  }
  return parts;
}

function pauseOf(gap: string): number {
  if (/[.!?…]/.test(gap)) {
    return AFTER_SENTENCE_MS;
  }
  return /[,;:()\n–—]/.test(gap) ? AFTER_PART_MS : 0;
}

const lengthsOf = new WeakMap<Clips, number[]>();

/** How many tokens recordings have: there are thousands of them, so it is counted once. */
function lengths(clips: Clips): number[] {
  let found = lengthsOf.get(clips);
  if (!found) {
    found = [...new Set([...clips.keys()].map((key) => key.split(' ').length))];
    lengthsOf.set(clips, found);
  }
  return found;
}
