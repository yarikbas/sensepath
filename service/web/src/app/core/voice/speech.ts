import { InjectionToken } from '@angular/core';
import { Observable } from 'rxjs';

/** What the person has answered about the microphone; `ask` means nothing yet. */
export type MicrophoneAccess = 'granted' | 'denied' | 'ask';

/** Port: turns the microphone into a stream of final transcripts. Unsubscribing stops listening. */
export interface SpeechInput {
  readonly supported: boolean;
  /** Fails when there is no access to the microphone or when recognition keeps failing. */
  listen(
    lang: string,
    capture?: (open: boolean) => void,
    select?: (first: string, alternatives: string[]) => string,
  ): Observable<string>;
  /** The words of a phrase that has not ended yet, so that "stop" does not wait for its end. */
  readonly unfinished: Observable<string>;
  /** Speech was detected but the final result contained no words. */
  readonly unrecognized?: Observable<void>;
  /** Drops the phrase that has begun already: it was said while the site itself was speaking. */
  forget(): void;
  /** Asks nobody and shows nothing. */
  access(): Promise<MicrophoneAccess>;
  /** The browser asks the person, unless it knows the answer; `missing` means there is no microphone. */
  requestAccess(): Promise<'granted' | 'denied' | 'missing'>;
}

export type VoiceCue = 'ready' | 'dictation' | 'accepted' | 'finished';

/** Port: reads text aloud. */
export interface SpeechOutput {
  readonly supported: boolean;
  /** Replaces what is being read now. Resolves when the text has been read, cancelled or could not be read. */
  speak(text: string, lang: string): Promise<void>;
  cancel(): void;
  /** This will be said soon: gets its sounds ahead. */
  prepare?(text: string, lang: string): Promise<void>;
  /** Many computers have no Ukrainian voice; then Ukrainian text is not heard at all. */
  hasVoice(lang: string): Promise<boolean>;
  /** True while something is being read, so the microphone can ignore our own voice. */
  isSpeaking(): boolean;
  /** The phrase goes on, but nothing has been heard for a while: its next sound is not there yet. */
  isWaiting?(): boolean;
  /** Short feedback independent of the spoken reply. */
  cue?(kind: VoiceCue): void;
  /** Something has been said aloud. Browsers may keep a page silent until the first key press or click. */
  readonly heard: boolean;
}

export const SPEECH_INPUT = new InjectionToken<SpeechInput>('SPEECH_INPUT');
export const SPEECH_OUTPUT = new InjectionToken<SpeechOutput>('SPEECH_OUTPUT');

/** i18n language code → BCP-47 tag understood by speech engines. */
export function speechLang(lang: string): string {
  const tags: Record<string, string> = { uk: 'uk-UA', en: 'en-US' };
  return tags[lang] ?? lang;
}
