import { letterDistance } from '../dictation/sounds-like';
import { normalizeTranscript } from './voice-command-matcher';

export interface Guess<TId extends string> {
  id: TId;
  phrase: string;
  /** False when the person should be asked first. */
  sure: boolean;
}

// Chosen on 1400 recordings of synthetic speech heard by five recognisers (issue #121): from 0.7 on
// no guess was wrong, between 0.65 and 0.7 every tenth was, below that every second one.
const SURE = 0.75;
const POSSIBLE = 0.65;
/** How much closer the best command has to be than the next one. */
const LEAD = 0.1;
/** Short words have too many neighbours: "вхід" and "вихід". */
const SHORTEST = 6;

/** The command whose phrase has the most letters in common with what was heard. */
export function closestCommand<TId extends string>(
  said: string,
  phrasesById: Partial<Record<TId, readonly string[]>>,
): Guess<TId> | null {
  const heard = letters(said);
  const ranked = (Object.entries(phrasesById) as [TId, readonly string[]][])
    .map(([id, phrases]) => {
      const [best] = phrases
        .map((phrase) => ({ phrase, score: likeness(heard, letters(phrase)) }))
        .sort((a, b) => b.score - a.score);
      return { id, phrase: best?.phrase ?? '', score: best?.score ?? 0 };
    })
    .sort((a, b) => b.score - a.score);
  const [first, second] = ranked;
  if (!first || first.score < POSSIBLE) {
    return null;
  }
  const sure = first.score >= SURE && first.score - (second?.score ?? 0) >= LEAD;
  return { id: first.id, phrase: first.phrase, sure };
}

function letters(text: string): string {
  return normalizeTranscript(text).replaceAll(' ', '');
}

function likeness(heard: string, phrase: string): number {
  return phrase.length < SHORTEST
    ? 0
    : 1 - letterDistance(heard, phrase) / Math.max(heard.length, phrase.length);
}
