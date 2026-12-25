/** Phrases that mean none of the commands: "котра година". */
export const NONE = 'none';

// Chosen on 129 free wordings and 35 phrases said to somebody else (issue #121): with these two of
// three wordings are understood that nothing else understands, and one of 35 other phrases is asked about.
const POSSIBLE = 0.35;
/** When the second command is this close to the first one, the person chooses. */
const LEAD = 0.1;

interface Example {
  id: string;
  vector: Float32Array;
}

/**
 * Compares a phrase with examples of every command. One example may be close by chance, so a command
 * is as close as its two closest examples are on average.
 */
export class ClosestMeaning {
  private readonly middle: Float32Array;
  private readonly examples: Example[];

  constructor(examples: readonly Example[]) {
    // All vectors of the model point roughly the same way; only the rest of them tells phrases apart.
    this.middle = examples[0].vector.map(
      (_, i) => examples.reduce((sum, { vector }) => sum + vector[i], 0) / examples.length,
    );
    this.examples = examples.map(({ id, vector }) => ({ id, vector: this.direction(vector) }));
  }

  /** The commands the phrase may mean: none, one, or two that are equally close. */
  find(vector: Float32Array, isPossible: (id: string) => boolean): string[] {
    const said = this.direction(vector);
    const scores = new Map<string, number[]>();
    for (const example of this.examples) {
      if (example.id === NONE || isPossible(example.id)) {
        const score = example.vector.reduce((sum, value, i) => sum + value * said[i], 0);
        scores.set(example.id, [...(scores.get(example.id) ?? []), score]);
      }
    }
    const [first, second] = [...scores]
      .map(([id, list]) => ({ id, score: averageOfTwoBest(list) }))
      .sort((a, b) => b.score - a.score);
    if (!first || first.id === NONE || first.score < POSSIBLE) {
      return [];
    }
    return second && second.id !== NONE && first.score - second.score < LEAD
      ? [first.id, second.id]
      : [first.id];
  }

  private direction(vector: Float32Array): Float32Array {
    const moved = vector.map((value, i) => value - this.middle[i]);
    const length = Math.hypot(...moved) || 1;
    return moved.map((value) => value / length);
  }
}

function averageOfTwoBest(scores: number[]): number {
  const best = scores.sort((a, b) => b - a).slice(0, 2);
  return best.reduce((sum, score) => sum + score, 0) / best.length;
}
