import { Injectable, computed, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { SPEECH_OUTPUT, speechLang } from '../voice/speech';
import { normalizeTranscript } from '../voice/voice-command-matcher';

const ON_KEY = 'sensepath.narration';
const OWN_READER_KEY = 'sensepath.ownReader';

/** The microphone hands over the end of our own phrase a moment after it was said. */
const ECHO_MS = 1000;
const LONG_ECHO = 4;
/** The page answers a voice command within this time. */
const ANSWER_MS = 3000;

/**
 * What the site says by itself: the whole interface, only what comes of voice commands, or nothing.
 */
export type NarrationMode = 'all' | 'answers' | 'off';

interface Phrase {
  text: string;
  lang: string;
  /** A newer phrase with the same key replaces one that still waits. */
  key: unknown;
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

  private readonly stored = signal<string | null>(load(ON_KEY));
  private readonly own = signal(load(OWN_READER_KEY) !== null);
  private readonly isInviting = signal(false);
  private readonly isVoiceMissing = signal(false);
  private readonly queue: Phrase[] = [];
  private current: Phrase | null = null;
  /** Said here and announced to screen readers at the same time; the page must not repeat it. */
  private announced: string | null = null;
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
  readonly on = computed(() => this.stored() === 'on');
  /** The person's own screen reader reads the site, so the site says nothing itself. */
  readonly ownReader = computed(() => !this.on() && this.own());
  /** A person who only speaks to the site has to hear what came of it. */
  readonly mode = computed<NarrationMode>(() =>
    this.on() ? 'all' : this.voiceControl() && !this.own() ? 'answers' : 'off',
  );
  readonly inviting = this.isInviting.asReadonly();
  /** The browser has no voice for the language of the site. */
  readonly voiceMissing = computed(() => this.on() && this.isVoiceMissing());

  constructor() {
    if (this.on()) {
      void this.findVoice();
    }
  }

  /** Offers to read the site aloud to someone who uses the keyboard; only until the first answer. */
  async invite(): Promise<void> {
    if (this.isInviting() || this.stored() !== null || !this.output.supported) {
      return;
    }
    this.isInviting.set(true);
    await this.sayInAnyVoice('narrator.invite', 'narrator.inviteEnglish');
  }

  async turnOn(): Promise<void> {
    const first = this.stored() === null;
    this.answer('on');
    await this.sayInAnyVoice(
      first ? 'narrator.turnedOnFirst' : 'narrator.turnedOn',
      'narrator.voiceMissingEnglish',
    );
  }

  turnOff(): void {
    const wasOn = this.on();
    this.answer('off');
    this.stop();
    if (wasOn && !this.own()) {
      void this.say(this.i18n.translate('narrator.turnedOff'));
    }
  }

  useOwnReader(): void {
    this.own.set(true);
    save(OWN_READER_KEY, 'yes');
    this.answer('off');
    this.stop();
  }

  /** Resolves when the text has been read or dropped. Without `wait` it replaces everything else. */
  say(
    text: string,
    { wait = false, key = null as unknown, lang = this.lang() } = {},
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
      this.queue.push({ text, lang, key, done });
      if (this.current === null) {
        this.next();
      }
    });
  }

  stop(): void {
    this.drop();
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
    this.announced = text;
  }

  /** True once for a text that has been said already. */
  wasSaid(text: string): boolean {
    const said = this.announced !== null && squeeze(this.announced) === squeeze(text);
    if (said) {
      this.announced = null;
    }
    return said;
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

  private drop(): void {
    this.queue.splice(0).forEach((p) => p.done());
    this.current?.done();
    this.current = null;
  }

  private answer(value: 'on' | 'off'): void {
    this.stored.set(value);
    this.isInviting.set(false);
    save(ON_KEY, value);
  }

  /** Without a Ukrainian voice Ukrainian text is silence, so the way out is said in English. */
  private async sayInAnyVoice(key: string, englishKey: string): Promise<void> {
    await ((await this.findVoice())
      ? this.say(this.i18n.translate(key))
      : this.say(this.i18n.translate(englishKey), { lang: speechLang('en') }));
  }

  private async findVoice(): Promise<boolean> {
    const found = await this.output.hasVoice(this.lang());
    this.isVoiceMissing.set(!found);
    return found;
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

function save(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage may be blocked (private mode); the choice then lasts until a reload.
  }
}
