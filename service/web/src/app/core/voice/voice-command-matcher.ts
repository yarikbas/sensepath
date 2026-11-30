/** Turns a speech-recognition transcript into a comparable form. */
export function normalizeTranscript(text: string): string {
  return text
    .toLocaleLowerCase()
    .replace(/[’ʼ`]/g, "'")
    .replace(/[^\p{L}\p{N}'\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Maps a free-form transcript to a command id using phrase lists
 * (the lists come from the i18n file of the current language).
 * Phrases match on whole words; the longest matching phrase wins.
 */
export class VoiceCommandMatcher<TId extends string = string> {
  private readonly phrases: { id: TId; phrase: string }[];

  constructor(phrasesById: Partial<Record<TId, readonly string[]>>) {
    this.phrases = (Object.entries(phrasesById) as [TId, readonly string[]][])
      .flatMap(([id, list]) => list.map((p) => ({ id, phrase: normalizeTranscript(p) })))
      .filter((p) => p.phrase.length > 0)
      .sort((a, b) => b.phrase.length - a.phrase.length);
  }

  match(transcript: string): TId | null {
    const padded = ` ${normalizeTranscript(transcript)} `;
    if (padded.trim().length === 0) {
      return null;
    }
    return this.phrases.find((p) => padded.includes(` ${p.phrase} `))?.id ?? null;
  }
}
