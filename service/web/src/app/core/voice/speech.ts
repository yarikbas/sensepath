import { InjectionToken } from '@angular/core';
import { Observable } from 'rxjs';

/** Port: turns the microphone into a stream of final transcripts. Unsubscribing stops listening. */
export interface SpeechInput {
  readonly supported: boolean;
  listen(lang: string): Observable<string>;
}

/** Port: reads text aloud. */
export interface SpeechOutput {
  readonly supported: boolean;
  speak(text: string, lang: string): void;
  cancel(): void;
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
