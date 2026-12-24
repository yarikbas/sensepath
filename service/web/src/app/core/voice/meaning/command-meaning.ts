import { Injectable, inject } from '@angular/core';
import { ClosestMeaning } from './closest-meaning';
import { PHRASE_VECTORS } from './phrase-vectors';

/**
 * Knows what a command means, not only its words: «внести гроші» is about the subscription. It is
 * ready some time after the microphone has been turned on; until then it finds nothing.
 */
@Injectable({ providedIn: 'root' })
export class CommandMeaning {
  private readonly vectors = inject(PHRASE_VECTORS);
  private closest: ClosestMeaning | null = null;
  private preparing = false;

  /** Loads the model and learns the examples once; after a failure the next call tries again. */
  async prepare(lang: string, examplesById: Record<string, readonly string[]>): Promise<void> {
    if (this.closest || this.preparing || !this.vectors.supports(lang)) {
      return;
    }
    this.preparing = true;
    try {
      const examples = Object.entries(examplesById).flatMap(([id, phrases]) =>
        phrases.map((phrase) => ({ id, phrase })),
      );
      const vectors = await this.vectors.of(examples.map(({ phrase }) => phrase));
      this.closest = new ClosestMeaning(examples.map(({ id }, i) => ({ id, vector: vectors[i] })));
    } catch {
      // Without the model the site understands what it understood before.
    } finally {
      this.preparing = false;
    }
  }

  get ready(): boolean {
    return this.closest !== null;
  }

  /** Up to two commands the phrase may mean. */
  async find(said: string, isPossible: (id: string) => boolean): Promise<string[]> {
    if (!this.closest) {
      return [];
    }
    try {
      const [vector] = await this.vectors.of([said]);
      return this.closest.find(vector, isPossible);
    } catch {
      return [];
    }
  }
}
