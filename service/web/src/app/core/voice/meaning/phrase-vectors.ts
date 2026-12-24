import { InjectionToken } from '@angular/core';

/** Port: turns phrases into vectors; phrases that mean the same get vectors that point the same way. */
export interface PhraseVectors {
  /** False for a language it does not know and for a person who saves traffic. */
  supports(lang: string): boolean;
  /** Fails when the model could not be loaded; the next call tries again. */
  of(phrases: readonly string[]): Promise<Float32Array[]>;
}

export const PHRASE_VECTORS = new InjectionToken<PhraseVectors>('PHRASE_VECTORS', {
  providedIn: 'root',
  // Without a model the site understands words only.
  factory: () => ({ supports: () => false, of: async () => [] }),
});
