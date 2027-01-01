import { DOCUMENT, DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { Subject } from 'rxjs';
import { SPEECH_OUTPUT, speechLang } from '../voice/speech';
import { normalizeTranscript } from '../voice/voice-command-matcher';

const ON_KEY = 'sensepath.narration';
const OWN_READER_KEY = 'sensepath.ownReader';

/** The microphone hands over the end of our own phrase a moment after it was said. */
const ECHO_MS = 2500;
/** One word may as well be an answer: only right after the phrase it is taken for ours. */
const SHORT_ECHO_MS = 700;
const LONG_ECHO = 4;
/** So many phrases get their sounds ahead. */
const AHEAD = 2;
/** The page answers a voice command within this time. */
const ANSWER_MS = 3000;
/** What was said here gets to the screen reader's live region within this time or never. */
const ANNOUNCE_MS = 5000;

/**
 * What the site says by itself: the whole interface, only what comes of voice commands, or nothing.
 */
export type NarrationMode = 'all' | 'answers' | 'off';

interface Phrase {
  text: string;
  lang: string;
  /** A newer phrase with the same key replaces one that still waits. */
  key: unknown;
  /** Newer phrases wait for it; only the person can stop it. */
  firm: boolean;
  /** A page can be resumed at the item that was interrupted. */
  resumable: boolean;
  /** A first-use hint is not part of the page to repeat. */
  once: boolean;
  done: () => void;
}

/**
 * Who reads the site aloud: the site itself, the person's own screen reader or nobody. A browser
 * does not tell a site that a screen reader is running, so the person says it once.
 * Also the only queue of phrases, so that the parts of the site do not interrupt each other.
 */
@Injectable({ providedIn: 'root' })
export class Narrator {
  private readonly output = inject(SPEECH_OUTPUT);
  private readonly i18n = inject(TranslocoService);

  private readonly isOn = signal(load(ON_KEY) === 'on');
  private readonly isPaused = signal(false);
  private readonly own = signal(load(OWN_READER_KEY) !== null);
  private readonly isVoiceMissing = signal(false);
  private readonly queue: Phrase[] = [];
  private current: Phrase | null = null;
  private readonly prepared = new WeakSet<Phrase>();
  /** Said here and announced to screen readers at the same time, and when; the page must not repeat it. */
  private readonly announced = new Map<string, number>();
  private urgent = 0;
  private lastSaid = { text: '', at: 0 };
  private lastFinished = '';
  private handledElement: Element | null = null;
  private commandAt = -Infinity;
  /** The site has just finished speaking or has been stopped. */
  readonly ended = new Subject<boolean>();
  private readonly voiceControl = signal(false);
  /** What was said last, with everything that was joined to it. */
  private lastWords: Omit<Phrase, 'done'>[] = [];
  /** The person has said something, so what is said next answers that and is not a part of what was before. */
  private isAsked = false;
  private error: { element: Element; text: string } | null = null;

  /** How many phrases have asked to be said at once. */
  get urgentCount(): number {
    return this.urgent;
  }

  /** The site reads itself aloud. */
  readonly on = computed(() => this.isOn() && !this.isPaused());
  /** The person has a screen reader and wants the site to keep silent, unless they ask it to read. */
  readonly hasOwnReader = this.own.asReadonly();
  /** The person's own screen reader reads the site, so the site says nothing itself. */
  readonly ownReader = computed(() => !this.on() && this.own());
  /** A person who only speaks to the site has to hear what came of it. */
  readonly mode = computed<NarrationMode>(() =>
    this.on() ? 'all' : this.voiceControl() && !this.own() ? 'answers' : 'off',
  );
  /** The browser has no voice for the language of the site. */
  readonly voiceMissing = computed(() => this.on() && this.isVoiceMissing());

  private readonly document = inject(DOCUMENT);

  constructor() {
    const visibility = () => {
      if (this.document.hidden) this.stop();
    };
    this.document.addEventListener('visibilitychange', visibility);
    inject(DestroyRef).onDestroy(() =>
      this.document.removeEventListener('visibilitychange', visibility),
    );
    if (this.on()) {
      void this.findVoice();
    }
  }

  /** Reading aloud alone, by its own key or command; it is remembered. */
  async turnOn(): Promise<void> {
    save(ON_KEY, 'on');
    this.isOn.set(true);
    await ((await this.findVoice())
      ? this.say(this.i18n.translate('narrator.turnedOn'))
      : this.sayNoVoice());
  }

  turnOff(): void {
    const wasOn = this.on();
    this.stop();
    this.set(false);
    if (wasOn && !this.own()) {
      void this.say(this.i18n.translate('narrator.turnedOff'));
    }
  }

  /** Reading as a part of the assistant, which remembers its own state and tells about it itself. */
  set(on: boolean): void {
    this.isOn.set(on);
    if (on) {
      void this.findVoice();
    } else {
      save(ON_KEY, null);
    }
  }

  /** Silent for a while; what the person has chosen stays. */
  pause(paused: boolean): void {
    if (paused) {
      this.stop();
    }
    this.isPaused.set(paused);
  }

  chooseReader(own: boolean): void {
    this.own.set(own);
    save(OWN_READER_KEY, own ? 'yes' : null);
    if (own) {
      this.stop();
      this.set(false);
    }
  }

  /** Without a Ukrainian voice Ukrainian text is silence, so the way out is said in English. */
  sayNoVoice(): Promise<void> {
    return this.say(this.i18n.translate('narrator.voiceMissingEnglish'), {
      lang: speechLang('en'),
    });
  }

  async findVoice(): Promise<boolean> {
    const found = await this.output.hasVoice(this.lang());
    this.isVoiceMissing.set(!found);
    return found;
  }

  /**
   * Resolves when the text has been read or dropped. Without `wait` it replaces everything else, but
   * a `firm` phrase is said to its end. After an `aside` "repeat" says what was said before it.
   */
  say(
    text: string,
    {
      wait = false,
      key = null as unknown,
      lang = this.lang(),
      firm = false,
      resumable = false,
      once = false,
      aside = false,
    } = {},
  ): Promise<void> {
    if (!text || this.document.hidden) {
      return Promise.resolve();
    }
    return new Promise((done) => {
      if (!wait) {
        this.urgent++;
        this.drop();
      } else if (key !== null) {
        const older = this.queue.findIndex((p) => p.key === key);
        if (older >= 0) {
          this.queue.splice(older, 1)[0].done();
        }
      }
      const phrase = { text, lang, key, firm, resumable, once };
      this.queue.push({ ...phrase, done });
      if (!aside) {
        if (!wait || (this.isAsked && !once)) {
          this.lastWords = [];
          this.isAsked = false;
        }
        if (!once) this.lastWords.push(phrase);
      }
      if (this.current === null) {
        this.next();
      } else {
        this.prepare();
      }
    });
  }

  /** Keep the boundaries of the items, even when a speech engine reads them as one list. */
  sayParts(parts: readonly string[], wait = false): Promise<void> {
    const spoken = parts
      .filter(Boolean)
      .map((part, index) => this.say(part, { wait: wait || index > 0, resumable: true }));
    return Promise.all(spoken).then(() => undefined);
  }

  /** Keep a still visible error available while the person moves to the field that fixes it. */
  rememberError(element: Element, text: string): void {
    this.error = { element, text };
  }

  /** These were the last words, e.g. the name of the button that has opened the page. */
  wasLast(text: string): boolean {
    const last = this.lastWords.at(-1);
    return last !== undefined && normalizeTranscript(last.text) === normalizeTranscript(text);
  }

  wasHeard(text: string): boolean {
    return this.lastFinished === text && this.output.heard;
  }

  /** Says the last words again. */
  repeat(): void {
    const [first, ...others] = this.lastWords;
    if (first) {
      const error = this.error;
      const includeError =
        error?.element.isConnected &&
        squeeze(error.element.textContent ?? '') === error.text &&
        !this.lastWords.some((phrase) => phrase.text.includes(error.text));
      if (includeError) void this.say(error.text);
      void this.say(first.text, { ...first, wait: includeError });
      others.forEach((phrase) => void this.say(phrase.text, { ...phrase, wait: true }));
    }
  }

  stop(ready = false): void {
    const wasSpeaking = this.current !== null;
    if (this.current?.resumable) {
      this.lastWords = [this.current, ...this.queue].filter((phrase) => !phrase.once);
    }
    this.drop(true);
    this.output.cancel();
    if (wasSpeaking || !ready) this.ended.next(ready);
  }

  get speaking(): boolean {
    return this.current !== null;
  }

  get isListening(): boolean {
    return this.voiceControl();
  }

  /** Moving to another control cuts the old description, but not a required notice. */
  interrupt(): void {
    if (this.current && !this.current.firm) this.stop();
  }

  /** The phrase that is being said now has these words, so the microphone may hear them from us. */
  isSaying(words: string): boolean {
    const now = this.current ? ` ${normalizeTranscript(this.current.text)} ` : '';
    return now.includes(` ${words} `);
  }

  /** Among the words of the current phrase or of the one before it, which the microphone may still bring. */
  hasJustSaid(words: string): boolean {
    const before = Date.now() - this.lastSaid.at < ECHO_MS ? this.lastSaid.text : '';
    return this.isSaying(words) || ` ${normalizeTranscript(before)} `.includes(` ${words} `);
  }

  followVoiceControl(active: boolean): void {
    this.voiceControl.set(active);
  }

  /** A voice command is being carried out now. */
  noteCommand(): void {
    this.isAsked = true;
    this.commandAt = Date.now();
  }

  get isAnswering(): boolean {
    return Date.now() - this.commandAt < ANSWER_MS;
  }

  /** What happens to this element right now is told by the caller, so the page must not repeat it. */
  handle(element: Element): void {
    this.handledElement = element;
    queueMicrotask(() => (this.handledElement = null));
  }

  isHandled(element: Element): boolean {
    return this.handledElement === element;
  }

  /**
   * The site has just said this itself: the end of a phrase or a long piece of it. A short piece
   * may well be an answer, like an option from a list that was read out.
   */
  isEcho(transcript: string): boolean {
    const age = Date.now() - this.lastSaid.at;
    if (age >= ECHO_MS) {
      return false;
    }
    const said = ` ${normalizeTranscript(this.lastSaid.text)} `;
    const heard = ` ${normalizeTranscript(transcript)} `;
    const words = heard.trim().split(' ').length;
    // A command offered in quotes is an expected answer once the prompt has finished.
    if (this.lastFinished === this.lastSaid.text && age >= SHORT_ECHO_MS) {
      const examples = this.lastSaid.text.matchAll(/[«“]([^»”]+)[»”]/g);
      // So is the name of the last thing to choose: "2. Додати свій предмет."
      const option = /^(?:Alt\+)?\d\. (.+)$/.exec(this.lastSaid.text)?.[1] ?? '';
      const answers = [option, ...[...examples].map((example) => example[1])];
      if (answers.some((answer) => normalizeTranscript(answer) === heard.trim())) {
        return false;
      }
      // "Як видалити акаунт?" is offered to be asked, in full or by its last words.
      const question = /([^.?!:]+)\?$/.exec(this.lastSaid.text.trim())?.[1];
      if (question && ` ${normalizeTranscript(question)} `.endsWith(heard)) {
        return false;
      }
    }
    return (
      (age < SHORT_ECHO_MS && said === heard) ||
      (words >= 2 && said.endsWith(heard)) ||
      (words >= LONG_ECHO && said.includes(heard))
    );
  }

  /** The same text is about to appear in the screen reader's live region. */
  willBeAnnounced(text: string): void {
    this.announced.set(squeeze(text), Date.now());
  }

  /** True once for a text that has been said already. */
  wasSaid(text: string): boolean {
    const key = squeeze(text);
    const at = this.announced.get(key);
    this.announced.delete(key);
    return at !== undefined && Date.now() - at < ANNOUNCE_MS;
  }

  private next(): void {
    const phrase = this.queue.shift();
    if (!phrase) {
      this.ended.next(true);
      return;
    }
    this.current = phrase;
    this.lastFinished = '';
    void this.output.speak(phrase.text, phrase.lang).then(() => {
      if (this.current === phrase) {
        this.lastFinished = phrase.text;
        this.lastSaid = { text: phrase.text, at: Date.now() };
        this.current = null;
        phrase.done();
        this.next();
      }
    });
    this.prepare();
  }

  /** Asked for only when its turn comes, a live sound would leave a silence before it. */
  private prepare(): void {
    for (const phrase of this.queue.slice(0, AHEAD)) {
      if (this.prepared.has(phrase)) continue;
      this.prepared.add(phrase);
      void this.output.prepare?.(phrase.text, phrase.lang);
    }
  }

  private drop(everything = false): void {
    this.queue.splice(0).forEach((p) => p.done());
    if (everything || !this.current?.firm) {
      if (this.current && this.output.isSpeaking()) {
        this.lastSaid = { text: this.current.text, at: Date.now() };
      }
      this.current?.done();
      this.current = null;
    }
  }

  private lang(): string {
    return speechLang(this.i18n.getActiveLang());
  }
}

export function squeeze(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function save(key: string, value: string | null): void {
  try {
    if (value === null) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  } catch {
    // Storage may be blocked (private mode); the choice then lasts until a reload.
  }
}
