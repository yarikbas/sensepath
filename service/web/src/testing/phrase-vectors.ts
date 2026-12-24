import { PhraseVectors } from '../app/core/voice/meaning/phrase-vectors';

const SIZE = 512;

/** Every phrase has a direction of its own unless a test says that it means the same as another one. */
export class FakePhraseVectors implements PhraseVectors {
  /** How many times something has been asked. */
  asked = 0;
  private readonly numbers = new Map<string, number>();
  private readonly meanings = new Map<string, string[]>();

  same(phrase: string, as: string): void {
    this.meanings.set(phrase, [as]);
  }

  between(phrase: string, ...others: string[]): void {
    this.meanings.set(phrase, others);
  }

  supports(): boolean {
    return true;
  }

  async of(phrases: readonly string[]): Promise<Float32Array[]> {
    this.asked++;
    return phrases.map((phrase) => {
      const vector = new Float32Array(SIZE);
      for (const meaning of this.meanings.get(phrase) ?? [phrase]) {
        vector[this.numberOf(meaning)] = 1;
      }
      return vector;
    });
  }

  private numberOf(phrase: string): number {
    if (!this.numbers.has(phrase)) {
      this.numbers.set(phrase, this.numbers.size);
    }
    return this.numbers.get(phrase)!;
  }
}
