import { DOCUMENT, DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { filter } from 'rxjs';
import { Narrator } from '../narrator/narrator';
import { OpenPage } from '../site-map/site-map';
import { TOUCH_SCREEN } from '../ui/touch-screen';
import { SPEECH_INPUT, SPEECH_OUTPUT } from '../voice/speech';
import { VoiceControlService } from '../voice/voice-control.service';
import { Assistant } from './assistant';

/** What a person is asked on arrival: whether they want the assistant, or only for the microphone. */
export type Question = 'welcome' | 'microphone';

const STATE_KEY = 'sensepath.assistant';
const RULES_KEY = 'sensepath.assistantRules';
/** Browsers do not take these keys for a wish to use the page and keep it silent. */
const IDLE_KEYS = ['Escape', 'Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock'];
/** These are told in another way where there are no keys. */
const TOUCH_TEXTS = ['howToChoose', 'askMicrophone', 'rulesKeys', 'silent'];
/** A voice that works starts within this time. */
const START_MS = 3000;

/**
 * The voice assistant as one thing with one switch: it reads the site aloud and listens to the
 * person. It speaks first and asks whether to go on with it. Only then it asks for the microphone.
 * It is silent for those who do not want it until they turn it on themselves.
 */
@Injectable({ providedIn: 'root' })
export class AssistantSwitch {
  private readonly input = inject(SPEECH_INPUT);
  private readonly output = inject(SPEECH_OUTPUT);
  private readonly narrator = inject(Narrator);
  private readonly voice = inject(VoiceControlService);
  private readonly assistant = inject(Assistant);
  private readonly i18n = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly openPage = inject(OpenPage);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly byTouch = inject(TOUCH_SCREEN);

  private readonly question = signal<Question | null>(null);
  private readonly isBlocked = signal(false);
  private readonly isMute = signal(false);
  /** Every answer of the person makes older questions pointless. */
  private turn = 0;
  private arrived = false;
  private path = '';

  /** What the person has not answered yet. */
  readonly asking = this.question.asReadonly();
  readonly on = computed(
    () => this.question() === null && (this.narrator.on() || this.voice.listening()),
  );
  /** The person wants the assistant, but the browser does not give the microphone. */
  readonly blocked = this.isBlocked.asReadonly();
  /** The browser keeps the page silent until the first key press. */
  readonly mute = this.isMute.asReadonly();

  constructor() {
    this.voice.dismissed.pipe(takeUntilDestroyed()).subscribe(() => this.turnOff());
    this.router.events
      .pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.onPage());
  }

  /** The button and Alt+V. */
  toggle(): void {
    if (this.on()) {
      this.turnOff();
    } else {
      void this.turnOn();
    }
  }

  /** The person has asked for the assistant, so it explains itself even when it cannot work. */
  turnOn(): Promise<void> {
    return this.start(false);
  }

  turnOff(): void {
    this.next();
    this.silence();
    void this.voice.tell(this.t('off'));
  }

  /**
   * The person does not want it now, and the site says nothing more. With `said` it first tells how
   * to bring the voice back: who pressed by ear may have meant the other answer.
   */
  refuse(said = false): void {
    this.next();
    this.silence();
    if (said) {
      void this.narrator.say(this.forDevice('silent'));
    }
  }

  /** Their own screen reader reads the site, or the site reads itself. */
  readWith(own: boolean): void {
    const listening = this.voice.listening();
    this.next();
    this.narrator.chooseReader(own);
    if (own) {
      if (!listening) {
        save(STATE_KEY, 'off');
        void this.voice.tell(this.t('ownReaderChosen'));
      }
    } else if (listening) {
      this.narrator.set(true);
    } else {
      void this.start(true);
    }
  }

  /** Escape: on the first screen it is the answer "without the voice", elsewhere the voice only stops. */
  hush(): void {
    if (this.question() === 'welcome') {
      this.refuse(this.output.heard);
      return;
    }
    if (this.question() !== null) {
      this.turn++;
      this.isMute.set(false);
    }
    this.voice.silence();
  }

  private onPage(): void {
    const path = this.router.url.split(/[?#]/)[0];
    if (!this.arrived) {
      this.arrived = true;
      this.path = path;
      void this.arrive();
    } else if (path !== this.path) {
      this.path = path;
      if (this.narrator.on()) {
        void this.narrator.say(this.pageNow(), { wait: true, key: 'page' });
      }
    }
  }

  /** The first page of a visit. */
  private async arrive(): Promise<void> {
    const state = load(STATE_KEY);
    if (state !== 'on' && this.narrator.on()) {
      // They have chosen reading alone, without the microphone.
      await this.sayFirst(this.next(), this.pageNow());
      return;
    }
    if (state === 'off') {
      return;
    }
    const turn = this.next();
    if (state !== 'on' && !this.narrator.hasOwnReader()) {
      // Only the welcome is said: the person may have a screen reader, and it names the buttons itself.
      this.question.set('welcome');
      this.pageIsKnown();
      await this.sayFirst(turn, `${this.t('welcome')} ${this.forDevice('howToChoose')}`);
      return;
    }
    const access = this.input.supported ? await this.input.access() : null;
    if (turn !== this.turn) {
      return;
    }
    if (this.narrator.hasOwnReader()) {
      if (state === 'on' && access === 'granted') {
        this.voice.start();
      }
      return;
    }
    this.narrator.set(true);
    const hello = this.t('welcomeBack');
    if (access !== 'ask') {
      if (access === 'granted') {
        this.voice.start();
      }
      const listening = access === 'granted' ? this.t('listening') : '';
      await this.sayFirst(turn, [hello, listening, this.pageNow()].filter(Boolean).join(' '));
      return;
    }
    this.question.set('microphone');
    await this.sayFirst(turn, `${hello} ${this.forDevice('askMicrophone')}`, true);
    if (turn === this.turn) {
      await this.openMicrophone(turn, true);
    }
  }

  /** With `readAnyway` the site is read also to those who do not give the microphone. */
  private async start(readAnyway: boolean): Promise<void> {
    const turn = this.next();
    this.narrator.stop();
    if (!this.input.supported) {
      this.begin([this.t('cannotListen')]);
      return;
    }
    const asks = (await this.input.access()) === 'ask';
    if (turn !== this.turn) {
      return;
    }
    if (asks) {
      if (readAnyway) {
        this.read();
      }
      // The question of the browser comes at once; how to answer it is said meanwhile.
      void this.explain(turn, readAnyway);
    }
    await this.openMicrophone(turn, readAnyway);
  }

  /** Nobody can voice the window of the browser, so the site has to be usable while it waits there. */
  private async explain(turn: number, readAnyway: boolean): Promise<void> {
    const said = this.voice.tell(this.forDevice('askMicrophone'));
    const { urgentCount } = this.narrator;
    await said;
    if (readAnyway && turn === this.turn && urgentCount === this.narrator.urgentCount) {
      this.begin([], { asking: true });
    }
  }

  /** The browser shows its own question, and the answer of the person decides. */
  private async openMicrophone(turn: number, readAnyway: boolean): Promise<void> {
    const answer = await this.input.requestAccess();
    if (turn !== this.turn) {
      return;
    }
    switch (answer) {
      case 'granted':
        this.voice.start();
        this.begin([this.t('thanks')]);
        break;
      case 'missing':
        this.begin([this.t('noMicrophone')]);
        break;
      case 'denied':
        if (readAnyway) {
          this.begin([this.t('readOnly')]);
          return;
        }
        this.next();
        this.silence();
        this.isBlocked.set(true);
        void this.voice.tell(this.t('denied'));
    }
  }

  /** From now on the site is read aloud, now and on the next visits. */
  private read(): void {
    save(STATE_KEY, 'on');
    if (!this.narrator.hasOwnReader()) {
      this.narrator.set(true);
    }
  }

  /** While the browser is still `asking`, its answer is waited for. */
  private begin(words: string[], { asking = false } = {}): void {
    if (!asking) {
      this.next();
    }
    this.read();
    for (const rules of this.voice.listening() ? ['rulesKeys', 'rules'] : ['rulesKeys']) {
      if (load(`${RULES_KEY}.${rules}`) === null) {
        save(`${RULES_KEY}.${rules}`, 'heard');
        words.push(this.forDevice(rules));
      }
    }
    void this.voice.tell([...words, this.pageNow()].join(' '));
  }

  private silence(): void {
    save(STATE_KEY, 'off');
    this.voice.stop();
    this.narrator.set(false);
    this.voice.silence();
  }

  private next(): number {
    this.question.set(null);
    this.isBlocked.set(false);
    this.isMute.set(false);
    return ++this.turn;
  }

  private pageNow(): string {
    this.pageIsKnown();
    return this.assistant.overview();
  }

  /** Every navigation puts the title into the live region; it is not to be said once more. */
  private pageIsKnown(): void {
    this.narrator.willBeAnnounced(this.i18n.translate(`pages.${this.openPage.id()}`));
  }

  /**
   * Browsers may keep a page silent until the person presses a key or clicks, and some do not say
   * so. The words are said at once and, if nobody could hear them, again at the first key.
   */
  private async sayFirst(turn: number, text: string, firm = false): Promise<void> {
    if (!this.output.supported) {
      return;
    }
    const speak = async () => {
      const found = await this.narrator.findVoice();
      if (turn === this.turn) {
        await (found ? this.narrator.say(text, { firm }) : this.narrator.sayNoVoice());
      }
    };
    const gesture = this.gesture();
    const first = speak();
    await Promise.race([first, gesture]);
    if (this.output.heard) {
      await first;
      return;
    }
    this.isMute.set(turn === this.turn);
    await gesture;
    if (turn !== this.turn) {
      return;
    }
    this.isMute.set(false);
    this.narrator.stop();
    const again = speak();
    await Promise.race([again, new Promise((r) => setTimeout(r, START_MS))]);
    if (this.output.heard) {
      await again;
    }
  }

  private gesture(): Promise<void> {
    return new Promise((resolve) => {
      const listeners = new AbortController();
      const options = { capture: true, signal: listeners.signal };
      const done = () => {
        listeners.abort();
        this.output.wake();
        resolve();
      };
      this.destroyRef.onDestroy(() => listeners.abort());
      this.document.addEventListener('pointerup', done, options);
      this.document.addEventListener(
        'keydown',
        (e) => {
          if (!IDLE_KEYS.includes(e.key)) {
            done();
          }
        },
        options,
      );
    });
  }

  /** Keys for a computer, gestures for a phone. */
  private forDevice(key: string): string {
    return this.t(this.byTouch && TOUCH_TEXTS.includes(key) ? `${key}Touch` : key);
  }

  private t(key: string): string {
    return this.i18n.translate(`assistantSwitch.${key}`);
  }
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
    // Storage may be blocked (private mode); the assistant then asks again after a reload.
  }
}
