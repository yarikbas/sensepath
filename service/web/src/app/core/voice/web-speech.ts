import { Observable } from 'rxjs';
import { SpeechInput, SpeechOutput } from './speech';

// Minimal shapes of the Web Speech API (not every TypeScript DOM lib ships them).
interface RecognitionResult {
  readonly isFinal: boolean;
  readonly [index: number]: { transcript: string };
}
interface RecognitionEvent {
  readonly resultIndex: number;
  readonly results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => Recognition;

/** Adapter: browser Web Speech API recognition (Chrome, Edge, Safari). */
export class WebSpeechInput implements SpeechInput {
  private readonly ctor: RecognitionCtor | undefined;

  constructor(win: object) {
    const w = win as {
      SpeechRecognition?: RecognitionCtor;
      webkitSpeechRecognition?: RecognitionCtor;
    };
    this.ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  }

  get supported(): boolean {
    return this.ctor !== undefined;
  }

  listen(lang: string): Observable<string> {
    return new Observable<string>((subscriber) => {
      if (!this.ctor) {
        subscriber.error('unsupported');
        return;
      }
      let active = true;
      const rec = new this.ctor();
      rec.lang = lang;
      rec.continuous = true;
      rec.interimResults = false;
      rec.onresult = (e) => {
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const result = e.results[i];
          if (result.isFinal) {
            subscriber.next(result[0].transcript);
          }
        }
      };
      rec.onerror = (e) => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          active = false;
          subscriber.error(e.error);
        }
      };
      // Browsers stop after a pause; keep listening while someone is subscribed.
      rec.onend = () => {
        if (active) {
          rec.start();
        }
      };
      rec.start();
      return () => {
        active = false;
        rec.stop();
      };
    });
  }
}

interface Synth {
  readonly speaking: boolean;
  speak(u: unknown): void;
  cancel(): void;
}
type UtteranceCtor = new (text: string) => { lang: string; rate: number };

/** Adapter: browser speechSynthesis. Uses whatever voices the OS provides. */
export class WebSpeechOutput implements SpeechOutput {
  private readonly synth: Synth | undefined;
  private readonly utterance: UtteranceCtor | undefined;

  constructor(win: object) {
    const w = win as { speechSynthesis?: Synth; SpeechSynthesisUtterance?: UtteranceCtor };
    this.synth = w.speechSynthesis;
    this.utterance = w.SpeechSynthesisUtterance;
  }

  get supported(): boolean {
    return this.synth !== undefined && this.utterance !== undefined;
  }

  speak(text: string, lang: string): void {
    if (!this.synth || !this.utterance) {
      return;
    }
    this.synth.cancel();
    const u = new this.utterance(text);
    u.lang = lang;
    this.synth.speak(u);
  }

  cancel(): void {
    this.synth?.cancel();
  }

  isSpeaking(): boolean {
    return this.synth?.speaking ?? false;
  }
}
