import { normalizeTranscript } from '../voice/voice-command-matcher';

/** A prepared question from the language file: `ask` holds other ways to say the same. */
export interface PreparedQuestion {
  title: string;
  answer: string;
  ask: readonly string[];
}

export interface Match {
  /** The question that surely was meant, or null. */
  answer: string | null;
  /** Up to three questions about the same thing, the closest first. */
  similar: string[];
}

interface Wording {
  id: string;
  words: string[];
}

/** From this score on the question is taken for understood. */
const SURE = 0.76;
/** Below this score a question has nothing in common with the asked one. */
const CLOSE = 0.3;
const MAX_SIMILAR = 3;
/** A word none of the questions has may be a detail or another subject, so it counts for less. */
const UNKNOWN = 0.6;

/**
 * Finds the prepared question a person means. No language model: it compares words, so it knows
 * nothing but the prepared questions, and it never leaves the browser. The rarer a word is among
 * the questions, the more it says about the meaning.
 */
export class QuestionMatcher {
  private readonly fillers: Set<string>;
  private readonly questionWords: Set<string>;
  private readonly wordings: Wording[];
  private readonly weights = new Map<string, number>();
  private readonly unknownWeight: number;

  constructor(
    questions: Record<string, Pick<PreparedQuestion, 'title' | 'ask'>>,
    fillerWords: readonly string[],
    questionWords: readonly string[],
  ) {
    this.fillers = new Set(fillerWords);
    this.questionWords = new Set(questionWords);
    this.wordings = Object.entries(questions).flatMap(([id, q]) =>
      [q.title, ...q.ask].map((text) => ({ id, words: this.wordsOf(text) })),
    );
    const count = Object.keys(questions).length;
    this.unknownWeight = Math.log(1 + count) * UNKNOWN;
    for (const word of new Set(this.wordings.flatMap((w) => w.words))) {
      const used = new Set(
        this.wordings.filter((w) => w.words.some((x) => sameWord(x, word))).map((w) => w.id),
      ).size;
      this.weights.set(word, Math.log(1 + count / used));
    }
  }

  find(text: string): Match {
    const asked = this.wordsOf(text);
    const best = new Map<string, number>();
    for (const wording of this.wordings) {
      const score = this.score(asked, wording.words);
      if (score > (best.get(wording.id) ?? 0)) {
        best.set(wording.id, score);
      }
    }
    const ranked = [...best].filter(([, score]) => score >= CLOSE).sort(([, a], [, b]) => b - a);
    return {
      answer: ranked.length > 0 && ranked[0][1] >= SURE ? ranked[0][0] : null,
      similar: ranked.slice(0, MAX_SIMILAR).map(([id]) => id),
    };
  }

  /** "Скажи, як…" is a question, "мої датасети" is a command. */
  isQuestion(text: string): boolean {
    const first = split(text).find((w) => this.questionWords.has(w) || !this.fillers.has(w));
    return first !== undefined && this.questionWords.has(first);
  }

  /** How much of both texts is common, 0..1. */
  private score(asked: string[], wording: string[]): number {
    const common = (from: string[], to: string[]) =>
      this.sum(from.filter((a) => to.some((b) => sameWord(a, b)))) / (this.sum(from) || 1);
    const known = common(wording, asked);
    const covered = common(asked, wording);
    return known + covered === 0 ? 0 : (2 * known * covered) / (known + covered);
  }

  private sum(words: string[]): number {
    return words.reduce((total, word) => total + this.weight(word), 0);
  }

  private weight(word: string): number {
    const exact = this.weights.get(word);
    if (exact !== undefined) {
      return exact;
    }
    for (const [known, weight] of this.weights) {
      if (sameWord(known, word)) {
        return weight;
      }
    }
    return this.unknownWeight;
  }

  private wordsOf(text: string): string[] {
    const words = [...new Set(split(text))];
    const telling = words.filter((w) => !this.fillers.has(w));
    // "Для чого цей сайт" is made of fillers only; then they are all there is to compare.
    return telling.length > 0 ? telling : words;
  }
}

function split(text: string): string[] {
  return normalizeTranscript(text).split(' ').filter(Boolean);
}

/** Ukrainian words change their endings ("пристрій", "пристрою"), so a long common start is enough. */
function sameWord(a: string, b: string): boolean {
  if (a === b) {
    return true;
  }
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  let common = 0;
  while (common < short.length && short[common] === long[common]) {
    common++;
  }
  return common === short.length
    ? short.length >= 3 && long.length - common <= 2
    : common >= 4 && common >= long.length * 0.6;
}
