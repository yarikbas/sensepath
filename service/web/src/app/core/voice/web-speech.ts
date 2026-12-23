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

/** Pauses after the first and the second failure in a row; the third one ends listening. */
const RETRY_AFTER_MS = [1000, 2000];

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
      let failure: string | null = null;
      let failures = 0;
      let retry: ReturnType<typeof setTimeout> | undefined;
      const rec = new this.ctor();
      rec.lang = lang;
      rec.continuous = true;
      rec.interimResults = false;
      rec.onresult = (e) => {
        failures = 0;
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
        } else if (e.error !== 'no-speech') {
          failure = e.error;
        }
      };
      // Browsers stop after a pause; keep listening while someone is subscribed.
      rec.onend = () => {
        if (!active) {
          return;
        }
        if (failure === null) {
          failures = 0;
          rec.start();
          return;
        }
        // No network, or another tab took the microphone: starting again at once would go round and round.
        const pause = RETRY_AFTER_MS[failures++];
        if (pause === undefined) {
          active = false;
          subscriber.error(failure);
          return;
        }
        failure = null;
        retry = setTimeout(() => rec.start(), pause);
      };
      rec.start();
      return () => {
        active = false;
        clearTimeout(retry);
        rec.stop();
      };
    });
  }
}

interface Synth {
  readonly speaking: boolean;
  speak(u: unknown): void;
  cancel(): void;
  getVoices(): { lang: string }[];
}
interface Utterance {
  lang: string;
  rate: number;
  onend: (() => void) | null;
  onerror: (() => void) | null;
}
/** Browsers load the list of voices in the background and may give an empty one at first. */
const VOICES_WAIT_MS = 100;
const VOICES_TRIES = 15;

type UtteranceCtor = new (text: string) => Utterance;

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

  speak(text: string, lang: string): Promise<void> {
    const { synth, utterance } = this;
    if (!synth || !utterance) {
      return Promise.resolve();
    }
    synth.cancel();
    const u = new utterance(text);
    u.lang = lang;
    return new Promise((resolve) => {
      u.onend = u.onerror = () => resolve();
      synth.speak(u);
    });
  }

  cancel(): void {
    this.synth?.cancel();
  }

  async hasVoice(lang: string): Promise<boolean> {
    const base = lang.split('-')[0].toLowerCase();
    for (let i = 0; i < VOICES_TRIES; i++) {
      const voices = this.synth?.getVoices() ?? [];
      if (voices.length > 0 || !this.synth) {
        // Android writes "uk_UA".
        return voices.some((v) => v.lang.toLowerCase().split(/[-_]/)[0] === base);
      }
      await new Promise((r) => setTimeout(r, VOICES_WAIT_MS));
    }
    return false;
  }

  isSpeaking(): boolean {
    return this.synth?.speaking ?? false;
  }
}
