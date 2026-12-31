import { Observable, Subject } from 'rxjs';
import { MicrophoneAccess, SpeechInput, SpeechOutput } from '../app/core/voice/speech';

/** Remembers what was said; a phrase lasts until `finish` or, with `instant`, no time at all. */
export class FakeSpeech implements SpeechOutput {
  supported = true;
  voices = true;
  instant = false;
  said: string[] = [];
  langs: string[] = [];
  cancelled = 0;
  speaking = false;
  /** False for a browser that keeps the page silent until the first key press. */
  heard = true;
  done: () => void = () => undefined;

  speak(text: string, lang: string): Promise<void> {
    this.said.push(text);
    this.langs.push(lang);
    return this.instant ? Promise.resolve() : new Promise((r) => (this.done = r));
  }

  async finish(): Promise<void> {
    this.done();
    await new Promise((r) => setTimeout(r));
  }

  cancel(): void {
    this.cancelled++;
    this.speaking = false;
    this.done();
  }

  isSpeaking(): boolean {
    return this.speaking;
  }

  async hasVoice(): Promise<boolean> {
    return this.voices;
  }
}

/** A microphone that hears what a test says; the person has not been asked about it yet. */
export class FakeMicrophone implements SpeechInput {
  supported = true;
  answer: 'granted' | 'denied' | 'missing' = 'granted';
  known: MicrophoneAccess = 'ask';
  asked = 0;
  listening = 0;
  lang = '';
  readonly heard = new Subject<string>();
  readonly unfinished = new Subject<string>();
  readonly unrecognized = new Subject<void>();
  forgotten = 0;

  forget(): void {
    this.forgotten++;
  }

  listen(lang: string, capture?: (open: boolean) => void): Observable<string> {
    this.lang = lang;
    return new Observable((subscriber) => {
      this.listening++;
      capture?.(true);
      const subscription = this.heard.subscribe(subscriber);
      return () => {
        this.listening--;
        subscription.unsubscribe();
      };
    });
  }

  async access(): Promise<MicrophoneAccess> {
    return this.known;
  }

  async requestAccess(): Promise<'granted' | 'denied' | 'missing'> {
    this.asked++;
    return this.answer;
  }
}
