import { Observable, Subject } from 'rxjs';
import { MicrophoneAccess, SpeechInput, SpeechOutput } from './speech';

// Minimal shapes of the Web Speech API (not every TypeScript DOM lib ships them).
interface RecognitionResult {
  readonly isFinal: boolean;
  readonly [index: number]: { transcript: string };
}
interface RecognitionEvent {
  readonly resultIndex: number;
  readonly results: ArrayLike<RecognitionResult>;
}
type PhraseCtor = new (phrase: string, boost: number) => object;
interface Recognition {
  phrases?: object[];
  lang: string;
  maxAlternatives?: number;
  continuous: boolean;
  interimResults: boolean;
  onspeechstart?: () => void;
  onaudiostart?: () => void;
  onaudioend?: () => void;
  onresult: ((e: RecognitionEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

interface Microphone {
  userAgent?: string;
  mediaDevices?: {
    getUserMedia(what: { audio: true }): Promise<{ getTracks(): { stop(): void }[] }>;
  };
  permissions?: { query(what: { name: PermissionName }): Promise<{ state: PermissionState }> };
}

/** Pauses after the first and the second failure in a row; the third one ends listening. */
const RETRY_AFTER_MS = [1000, 2000];

/** Adapter: browser Web Speech API recognition (Chrome, Edge, Safari). */
export class WebSpeechInput implements SpeechInput {
  private readonly ctor: RecognitionCtor | undefined;
  private readonly phrase?: PhraseCtor;
  private readonly unsupportedHints = new Set<string>();
  private readonly microphone: Microphone;
  private readonly unfinishedWords = new Subject<string>();
  /** Starts the recognition that works now anew, when a phrase has begun in it. */
  private restart: () => void = () => undefined;

  readonly unrecognized = new Subject<void>();
  readonly unfinished = this.unfinishedWords.asObservable();

  constructor(win: object) {
    const w = win as {
      navigator?: Microphone;
      SpeechRecognitionPhrase?: PhraseCtor;
      SpeechRecognition?: RecognitionCtor;
      webkitSpeechRecognition?: RecognitionCtor;
    };
    this.phrase = w.SpeechRecognitionPhrase;
    this.ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    this.microphone = w.navigator ?? {};
  }

  get supported(): boolean {
    return this.ctor !== undefined;
  }

  async access(): Promise<MicrophoneAccess> {
    try {
      const name = 'microphone' as PermissionName;
      const answer = await this.microphone.permissions?.query({ name });
      return !answer || answer.state === 'prompt' ? 'ask' : answer.state;
    } catch {
      // Some browsers do not tell about the microphone; asking the person always works.
      return 'ask';
    }
  }

  async requestAccess(): Promise<'granted' | 'denied' | 'missing'> {
    const { mediaDevices } = this.microphone;
    if (!mediaDevices) {
      return 'missing';
    }
    try {
      const stream = await mediaDevices.getUserMedia({ audio: true });
      // Only the answer was needed: recognition opens the microphone by itself.
      stream.getTracks().forEach((track) => track.stop());
      return 'granted';
    } catch (e) {
      return (e as Partial<DOMException>).name === 'NotFoundError' ? 'missing' : 'denied';
    }
  }

  forget(): void {
    this.restart();
  }

  listen(
    lang: string,
    capture?: (open: boolean) => void,
    select?: (first: string, alternatives: string[]) => string,
    hints?: Observable<readonly string[]>,
  ): Observable<string> {
    return new Observable<string>((subscriber) => {
      if (!this.ctor) {
        subscriber.error('unsupported');
        return;
      }
      let active = true;
      let hasBegun = false;
      let isRestarting = false;
      let failure: string | null = null;
      let failures = 0;
      let retry: ReturnType<typeof setTimeout> | undefined;
      const rec = new this.ctor();
      rec.lang = lang;
      if (select) rec.maxAlternatives = 3;
      const Phrase = this.phrase;
      let biased = false;
      let rejected = this.unsupportedHints.has(lang);
      const context =
        !rejected && Phrase && 'phrases' in rec
          ? hints?.subscribe((words) => {
              if (!active || rejected || (!biased && !words.length)) return;
              try {
                rec.phrases = words.map((text) => new Phrase(text, 2));
                biased = words.length > 0;
              } catch {
                // Some engines expose the property but refuse updates.
                rejected = true;
              }
            })
          : undefined;
      rec.continuous = true;
      // Android calls every unfinished phrase a finished one.
      rec.interimResults = !/android/i.test(this.microphone.userAgent ?? '');
      let speechDetected = false;
      rec.onspeechstart = () => {
        speechDetected = active && !isRestarting;
      };
      rec.onaudiostart = () => {
        if (active) capture?.(true);
      };
      rec.onaudioend = () => {
        if (active) capture?.(false);
      };
      rec.onresult = (e) => {
        if (!active || isRestarting) return;
        failures = 0;
        for (let i = e.resultIndex; active && !isRestarting && i < e.results.length; i++) {
          const result = e.results[i];
          hasBegun = !result.isFinal;
          const text = result[0]?.transcript.trim();
          const emptySpeech = speechDetected && result.isFinal && !text;
          if (result.isFinal) speechDetected = false;
          if (emptySpeech && i === e.results.length - 1) this.unrecognized.next();
          if (!text) continue;
          if (!result.isFinal) this.unfinishedWords.next(text);
          else {
            const other = [result[1], result[2]].map((a) => a?.transcript.trim()).filter(Boolean);
            subscriber.next(select && other.length ? select(text, other) : text);
          }
        }
      };
      this.restart = () => {
        if (hasBegun) {
          hasBegun = false;
          isRestarting = true;
          rec.abort();
        }
      };
      rec.onerror = (e) => {
        if (!active) return;
        // Chrome can report the same rejection twice before a single end event.
        if (e.error === 'phrases-not-supported' && (biased || rejected)) {
          if (!biased) return;
          this.unsupportedHints.add(lang);
          biased = false;
          rejected = true;
          rec.phrases = [];
          return;
        }
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          active = false;
          subscriber.error(e.error);
        } else if (e.error !== 'no-speech' && !(isRestarting && e.error === 'aborted')) {
          failure = e.error;
        }
      };
      // Browsers stop after a pause; keep listening while someone is subscribed.
      rec.onend = () => {
        if (!active) {
          return;
        }
        capture?.(false);
        speechDetected = false;
        hasBegun = false;
        isRestarting = false;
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
        context?.unsubscribe();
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
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((e?: { error?: string }) => void) | null;
}
/** Browsers load the list of voices in the background and may give an empty one at first. */
const VOICES_WAIT_MS = 100;
const VOICES_TRIES = 15;
/** Letters of one phrase, unless a single sentence is longer. */
const MOST_AT_ONCE = 200;

type UtteranceCtor = new (text: string) => Utterance;

/** Adapter: browser speechSynthesis. Uses whatever voices the OS provides. */
export class WebSpeechOutput implements SpeechOutput {
  private readonly synth: Synth | undefined;
  private readonly utterance: UtteranceCtor | undefined;
  private hasStarted = false;
  /** Chrome may drop a phrase nobody points to, and then never says that it has ended. */
  private current: Utterance[] = [];

  constructor(win: object) {
    const w = win as { speechSynthesis?: Synth; SpeechSynthesisUtterance?: UtteranceCtor };
    this.synth = w.speechSynthesis;
    this.utterance = w.SpeechSynthesisUtterance;
  }

  get supported(): boolean {
    return this.synth !== undefined && this.utterance !== undefined;
  }

  get heard(): boolean {
    return this.hasStarted;
  }

  speak(text: string, lang: string): Promise<void> {
    const { synth, utterance } = this;
    if (!synth || !utterance) {
      return Promise.resolve();
    }
    synth.cancel();
    return new Promise((resolve) => {
      const pieces = inPieces(text);
      this.current = pieces.map((piece, i) => {
        const u = new utterance(piece);
        u.lang = lang;
        u.onstart = () => (this.hasStarted = true);
        // After a piece that has failed the browser goes on with the next one, unless all was stopped.
        u.onerror = (e) => {
          const stopped = e?.error === 'canceled' || e?.error === 'interrupted';
          if (stopped || i === pieces.length - 1) resolve();
        };
        return u;
      });
      this.current.at(-1)!.onend = () => resolve();
      this.current.forEach((u) => synth.speak(u));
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

/** Some voices fall silent in the middle of a long text, so it is given to them by sentences. */
function inPieces(text: string): string[] {
  const pieces: string[] = [];
  for (const sentence of text.match(/.+?(?:[.!?…]\s+|$)/gs) ?? [text]) {
    const last = pieces.at(-1);
    if (last !== undefined && last.length + sentence.length <= MOST_AT_ONCE) {
      pieces[pieces.length - 1] = last + sentence;
    } else {
      pieces.push(sentence);
    }
  }
  return pieces;
}
