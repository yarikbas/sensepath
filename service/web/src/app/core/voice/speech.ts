import { InjectionToken } from '@angular/core';
import { Observable } from 'rxjs';

/** Port: turns the microphone into a stream of final transcripts. Unsubscribing stops listening. */
export interface SpeechInput {
  readonly supported: boolean;
  /** Fails when there is no access to the microphone or when recognition keeps failing. */
  listen(lang: string): Observable<string>;
}

/** Port: reads text aloud. */
export interface SpeechOutput {
  readonly supported: boolean;
  /** Replaces what is being read now. Resolves when the text has been read, cancelled or could not be read. */
  speak(text: string, lang: string): Promise<void>;
  cancel(): void;
  /** Many computers have no Ukrainian voice; then Ukrainian text is not heard at all. */
  hasVoice(lang: string): Promise<boolean>;
  /** True while something is being read, so the microphone can ignore our own voice. */
  isSpeaking(): boolean;
}

export const SPEECH_INPUT = new InjectionToken<SpeechInput>('SPEECH_INPUT');
export const SPEECH_OUTPUT = new InjectionToken<SpeechOutput>('SPEECH_OUTPUT');

/** i18n language code → BCP-47 tag understood by speech engines. */
export function speechLang(lang: string): string {
  const tags: Record<string, string> = { uk: 'uk-UA', en: 'en-US' };
  return tags[lang] ?? lang;
}
