/** The special pieces come first in the vocabulary: start, padding, end, unknown. */
const START = 0;
const END = 2;
const UNKNOWN = 3;
/** An unknown letter costs more than the rarest known piece. */
const PENALTY = 10;
/** The mark of a beginning of a word. */
const WORD = '▁';

/**
 * Cuts a phrase into the pieces the model knows: of all the ways to do it the most likely one
 * (a unigram SentencePiece model, solved by Viterbi).
 */
export class Pieces {
  private readonly known = new Map<string, { id: number; score: number }>();
  private readonly longest: number;
  private readonly unknownScore: number;

  constructor(vocabulary: readonly (readonly [piece: string, score: number])[]) {
    let longest = 1;
    let lowest = 0;
    vocabulary.forEach(([piece, score], id) => {
      if (id > UNKNOWN) {
        this.known.set(piece, { id, score });
        longest = Math.max(longest, piece.length);
        lowest = Math.min(lowest, score);
      }
    });
    this.longest = longest;
    this.unknownScore = lowest - PENALTY;
  }

  idsOf(phrase: string): number[] {
    const text = WORD + phrase.trim().replace(/\s+/g, WORD);
    const best = [0, ...Array<number>(text.length).fill(-Infinity)];
    const last = Array.from({ length: text.length + 1 }, () => ({ start: 0, id: UNKNOWN }));
    for (let start = 0; start < text.length; start++) {
      const reach = (end: number, id: number, score: number) => {
        if (best[start] + score > best[end]) {
          best[end] = best[start] + score;
          last[end] = { start, id };
        }
      };
      for (let end = start + 1; end <= Math.min(text.length, start + this.longest); end++) {
        const piece = this.known.get(text.slice(start, end));
        if (piece) {
          reach(end, piece.id, piece.score);
        }
      }
      reach(start + 1, UNKNOWN, this.unknownScore);
    }
    const ids = [END];
    for (let end = text.length; end > 0; end = last[end].start) {
      ids.unshift(last[end].id);
    }
    return [START, ...ids];
  }
}
