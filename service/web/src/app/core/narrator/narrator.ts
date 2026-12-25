import { Injectable, computed, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { SPEECH_OUTPUT, speechLang } from '../voice/speech';
import { normalizeTranscript } from '../voice/voice-command-matcher';

const ON_KEY = 'sensepath.narration';
const OWN_READER_KEY = 'sensepath.ownReader';
const SPEED_KEY = 'sensepath.speed';

/** People who listen to screen readers follow speech twice as fast as the usual one. */
export const SPEEDS = [1, 1.25, 1.5, 2] as const;
export type Speed = (typeof SPEEDS)[number];

/** The microphone hands over the end of our own phrase a moment after it was said. */
const ECHO_MS = 1000;
const LONG_ECHO = 4;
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
  private readonly own = signal(load(OWN_READER_KEY) !== null);
  private readonly isVoiceMissing = signal(false);
  private readonly chosenSpeed = signal(savedSpeed());
  private readonly queue: Phrase[] = [];
  private current: Phrase | null = null;
  /** Said here and announced to screen readers at the same time, and when; the page must not repeat it. */
  private readonly announced = new Map<string, number>();
  private urgent = 0;
  private lastSaid = { text: '', at: 0 };
  private handledElement: Element | null = null;
  private commandAt = -Infinity;
  private readonly voiceControl = signal(false);

  /** How many phrases have asked to be said at once. */
  get urgentCount(): number {
    return this.urgent;
  }

  /** The site reads itself aloud. */
  readonly on = this.isOn.asReadonly();
  /** The person has a screen reader and wants the site to keep silent, unless they ask it to read. */
  readonly hasOwnReader = this.own.asReadonly();
  /** The person's own screen reader reads the site, so the site says nothing itself. */
  readonly ownReader = computed(() => !this.on() && this.own());
  /** A person who only speaks to the site has to hear what came of it. */
  readonly mode = computed<NarrationMode>(() =>
    this.on() ? 'all' : this.voiceControl() && !this.own() ? 'answers' : 'off',
  );
  /** How fast the site speaks; one of {@link SPEEDS}. */
  readonly speed = this.chosenSpeed.asReadonly();
  /** The browser has no voice for the language of the site. */
  readonly voiceMissing = computed(() => this.on() && this.isVoiceMissing());

  constructor() {
    this.output.speed = this.speed();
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

  chooseReader(own: boolean): void {
    this.own.set(own);
    save(OWN_READER_KEY, own ? 'yes' : null);
    if (own) {
      this.stop();
      this.set(false);
    }
  }

  chooseSpeed(speed: Speed): void {
    this.chosenSpeed.set(speed);
    this.output.speed = speed;
    save(SPEED_KEY, speed === 1 ? null : String(speed));
  }

  /** One step faster (1) or slower (-1); false when there is nowhere to go. */
  changeSpeed(step: 1 | -1): boolean {
    const next = SPEEDS[SPEEDS.indexOf(this.speed()) + step];
    if (next === undefined) {
      return false;
    }
    this.chooseSpeed(next);
    return true;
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
   * a `firm` phrase is said to its end.
   */
  say(
    text: string,
    { wait = false, key = null as unknown, lang = this.lang(), firm = false } = {},
  ): Promise<void> {
    if (!text) {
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
      this.queue.push({ text, lang, key, firm, done });
      if (this.current === null) {
        this.next();
      }
    });
  }

  stop(): void {
    this.drop(true);
    this.output.cancel();
  }

  followVoiceControl(active: boolean): void {
    this.voiceControl.set(active);
  }

  /** A voice command is being carried out now. */
  noteCommand(): void {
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
    if (Date.now() - this.lastSaid.at >= ECHO_MS) {
      return false;
    }
    const said = ` ${normalizeTranscript(this.lastSaid.text)} `;
    const heard = ` ${normalizeTranscript(transcript)} `;
    const words = heard.trim().split(' ').length;
    return (words >= 2 && said.endsWith(heard)) || (words >= LONG_ECHO && said.includes(heard));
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
      return;
    }
    this.current = phrase;
    void this.output.speak(phrase.text, phrase.lang).then(() => {
      this.lastSaid = { text: phrase.text, at: Date.now() };
      if (this.current === phrase) {
        this.current = null;
        phrase.done();
        this.next();
      }
    });
  }

  private drop(everything = false): void {
    this.queue.splice(0).forEach((p) => p.done());
    if (everything || !this.current?.firm) {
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

function savedSpeed(): Speed {
  return SPEEDS.find((speed) => String(speed) === load(SPEED_KEY)) ?? 1;
}
