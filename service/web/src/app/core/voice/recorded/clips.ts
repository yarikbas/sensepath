/** What is said in a recording (see `keyOf`) → the name of its file. */
export type Clips = ReadonlyMap<string, string>;

/** A recording, or silence in milliseconds. */
type Sound = { clip: string } | { pause: number };
/** Words without a recording. They may come with what to do when nobody can say them. */
export interface Words {
  text: string;
  otherwise?: readonly Step[];
}
/** A sentence with a number: all of it is said or nothing, because a part of a sum is another sum. */
export interface Whole {
  whole: string;
  steps: readonly (Sound | Words)[];
}
/** A part of a phrase. */
export type Step = Sound | Words | Whole;

/** The same as in tools/voice/texts.py, which makes the list of recordings. */
const TOKENS = /\d+|\p{L}+(?:'\p{L}+)*|[%@+]|(?<=[\p{L}\d_])[._/:,-](?=[\p{L}\d_])/gu;
/** Numbers are written as "10 000", with a space that does not break the line. */
const THOUSANDS = /(?<=\d)[\u00a0\u202f](?=\d{3}(?!\d))/g;
/** "5,00 USD" is five dollars. */
const NO_COINS = /(?<=\d)[,.]00(?=[\s\u00a0\u202f](?:USD|UAH|грн))/g;
/** "07:36" is seven thirty-six: the zero is only for the eye. */
const EARLY_HOUR = /(?<![\d:])0(?=\d:\d\d(?![\d:]))/g;

const AFTER_SENTENCE_MS = 280;
const AFTER_PART_MS = 120;
/** Longer than anything inside an item, so that a digit never seems to belong to the one before. */
const BEFORE_BUTTON_MS = 450;
/** "Кнопка 3: «Профіль»": the digit is known to everybody, the name may be anything. */
const BUTTON = /^\s*(кнопка \d):\s+(?=\S)/iu;
/** Their dot does not end a sentence. */
const SHORTENED = new Set(['р', 'грн', 'хв', 'год']);
/** Longer numbers are codes, and those are said by digits. */
const MOST_DIGITS = 6;

/** Short combinations of complete phrases and names still sound natural. */
const FEW_PIECES = 3;
/** A voice needs about a second for so many letters, and people wait for its first word. */
const LONG_SENTENCE = 120;
const SENTENCE = /.+?(?:[.!?…]+[»”"]?(?=\s+[^\p{Ll}]|\s*$)|\n|$)/gsu;

interface Token {
  key: string;
  start: number;
  end: number;
}

/**
 * The same as `stepsOf` for a voice that can say anything: a sentence that would be put together from single
 * words is said by it as a whole.
 */
export function liveStepsOf(text: string, clips: Clips): Step[] {
  if (text.includes('\n\n')) {
    return text
      .split(/\n{2,}/)
      .flatMap((section, index) => [
        ...(index ? [{ pause: 650 }] : []),
        ...liveStepsOf(section.trim(), clips),
      ]);
  }
  const written = normalized(text);
  if (letters(written, clips)) {
    return wholeNumbers(written, clips);
  }
  let separate = false;
  const found = written.match(SENTENCE) ?? [];
  const sentences = found.map((sentence): Step[] => {
    // A spelling can be between a field label and the next instruction. Keep each letter
    // separate even when the live voice could read the whole sentence.
    const label = sentence.indexOf(': ');
    const value = sentence
      .slice(label < 0 ? 0 : label + 2)
      .trim()
      .replace(/\.$/, '');
    if (letters(value, clips)) {
      separate = true;
      const prefix =
        label < 0
          ? []
          : [...wholeNumbers(sentence.slice(0, label), clips), { pause: AFTER_PART_MS }];
      return [...prefix, ...wholeNumbers(value, clips)];
    }
    const button = BUTTON.exec(sentence);
    const digit = button && clips.get(button[1].toLowerCase());
    if (button && digit) {
      separate = true;
      const named = sentence.slice(button[0].length);
      const name = isWordByWord(named, clips) ? partsOf(named, clips) : liveStepsOf(named, clips);
      return [{ clip: digit }, { pause: AFTER_PART_MS }, ...name];
    }
    const steps = stepsOf(sentence, clips);
    if (!isChoppy(sentence, steps) && !hasLoneWords(sentence, clips))
      return wholeNumbers(sentence, clips);
    separate = true;
    return partsOf(sentence, clips);
  });
  if (!separate) {
    return wholeNumbers(written, clips);
  }
  return sentences
    .map((steps, i) => ({ steps, pause: pauseBefore(found[i]) }))
    .filter(({ steps }) => steps.length > 0)
    .flatMap(({ steps, pause }, i) => (i > 0 ? [{ pause }, ...steps] : steps));
}

function pauseBefore(sentence: string): number {
  return BUTTON.test(sentence) ? BEFORE_BUTTON_MS : AFTER_SENTENCE_MS;
}

function isChoppy(sentence: string, steps: readonly Step[]): boolean {
  const pieces = steps.filter((step) => !('pause' in step)).length;
  if (pieces < FEW_PIECES || !/[а-яіїєґ]/i.test(sentence)) return false;
  const tokens = tokensOf(sentence);
  // Even a short instruction sounds broken when each word has its own recording.
  if (pieces === FEW_PIECES) return tokens.length === pieces && !/\d/.test(sentence);
  return pieces > tokens.length / 2;
}

/** A name, even of two words, with a recording for each of them only, or for some of them. */
function isWordByWord(name: string, clips: Clips): boolean {
  const pieces = stepsOf(name, clips).filter((step) => !('pause' in step));
  const isMixed = pieces.some((step) => 'text' in step);
  return pieces.length > 1 && (isMixed || pieces.length === tokensOf(name).length);
}

/** Two words of a name next to each other, each from its own recording: "… «пристрій | мовчить»". */
function hasLoneWords(sentence: string, clips: Clips): boolean {
  const pieces = planOf(sentence, clips);
  return pieces.some(({ step, start }, i) => {
    const next = pieces[i + 1];
    if (pieces.length < FEW_PIECES || !next || !('clip' in step) || !('clip' in next.step))
      return false;
    const isWord = (from: number, to?: number) => {
      const said = sentence.slice(from, to).match(/[\p{L}\d]+/gu) ?? [];
      return said.length === 1 && /[а-яіїєґ]/i.test(said[0]);
    };
    return isWord(start, next.start) && isWord(next.start, pieces[i + 2]?.start);
  });
}

function partsOf(sentence: string, clips: Clips): Step[] {
  const parts: string[] = [];
  for (const part of sentence.trim().split(/(?<=[,;:])\s+/)) {
    const joined = `${parts.at(-1) ?? ''} ${part}`.trim();
    if (parts.length > 0 && joined.length > LONG_SENTENCE) {
      parts.push(part);
    } else {
      parts.splice(-1, 1, joined);
    }
  }
  return parts.flatMap((part, i) => [
    ...(i > 0 ? [{ pause: AFTER_PART_MS }] : []),
    { text: part, otherwise: wholeNumbers(part, clips) },
  ]);
}

function normalized(text: string): string {
  return text.normalize('NFC').replace(THOUSANDS, '').replace(NO_COINS, '').replace(EARLY_HOUR, '');
}

/** The same as `stepsOf`, with the sentences that have a number kept together. */
function wholeNumbers(text: string, clips: Clips): Step[] {
  const spelled = letters(text, clips);
  if (spelled) {
    return /\d/.test(text) ? [{ whole: text.trim(), steps: spelled }] : spelled;
  }
  const found = planOf(text, clips);
  const steps: Step[] = [];
  for (let from = 0; from < found.length;) {
    const end = found.findIndex(
      ({ step }, i) => i >= from && 'pause' in step && step.pause >= AFTER_SENTENCE_MS,
    );
    const to = end < 0 ? found.length : end;
    const whole = text.slice(found[from].start, found[to + 1]?.start).trim();
    const inside = found.slice(from, to).map(({ step }) => step);
    steps.push(...(/\d/.test(whole) ? [{ whole, steps: inside }] : inside));
    steps.push(...found.slice(to, to + 1).map(({ step }) => step));
    from = to + 1;
  }
  return steps;
}

/** Finds the longest recordings that make up the text. */
export function stepsOf(text: string, clips: Clips): (Sound | Words)[] {
  const written = normalized(text);
  return letters(written, clips) ?? planOf(written, clips).map(({ step }) => step);
}

/** The parts of a text and where their words begin in it. */
function planOf(written: string, clips: Clips): { step: Sound | Words; start: number }[] {
  const tokens = tokensOf(written);
  const letter = tokens.length === 1 ? clips.get(`#${tokens[0].key}`) : undefined;
  if (letter !== undefined) {
    // What somebody types is said letter by letter: "в" is a letter there, not a preposition.
    return [{ step: { clip: letter }, start: tokens[0].start }];
  }
  const longest = Math.max(1, ...lengths(clips));
  const steps: { step: Sound | Words; start: number }[] = [];
  let unknown: { start: number; end: number } | null = null;
  const endUnknown = () => {
    if (unknown) {
      const text = written.slice(unknown.start, unknown.end);
      steps.push({ step: { text }, start: unknown.start });
      unknown = null;
    }
  };

  for (let i = 0; i < tokens.length;) {
    const [names, count] = known(tokens, i, Math.min(longest, tokens.length - i), clips);
    const last = tokens[i + count - 1];
    const next = tokens[i + count];
    const gap = written.slice(last.end, next?.start);
    const goesOnAfterDot = SHORTENED.has(last.key) && /^[\p{Ll}\d]/u.test(written[next?.start]);
    const pause = next && !goesOnAfterDot ? pauseOf(gap) : 0;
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
    const { start } = tokens[i];
    steps.push(...(names ?? []).map((clip) => ({ step: { clip }, start })));
    if (pause > 0) {
      steps.push({ step: { pause }, start: last.end });
    }
    i += count;
  }
  return steps;
}

export function isLatin(word: string): boolean {
  return /[a-z]/i.test(word) && !/[а-яіїєґ]/i.test(word);
}

/** A text read letter by letter: "в, о, крапка". There "в" is the name of a letter as well. */
function letters(text: string, clips: Clips): (Sound | Words)[] | null {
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
  // Without an English voice, a shortcut must never lose its modifier and sound like a digit.
  if (key === 'alt' && tokens[from + 1]?.key === '+') {
    const letters = ['#a', '#l', '#t'].map((letter) => clips.get(letter));
    if (letters.every((letter) => letter !== undefined)) return [letters, 1];
  }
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
