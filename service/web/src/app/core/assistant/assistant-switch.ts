import {
  DOCUMENT,
  DestroyRef,
  Injectable,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { filter } from 'rxjs';
import { assistantIn } from '../auth/access';
import { AuthService } from '../auth/auth.service';
import { Narrator } from '../narrator/narrator';
import { TOUCH_ONLY } from '../ui/touch';
import { TextField, nameOf } from '../dictation/fields';
import { Screen, isTextField } from '../screens/screen';
import { OpenPage, screenOf } from '../site-map/site-map';
import { SPEECH_INPUT, SPEECH_OUTPUT } from '../voice/speech';
import { VoiceControlService } from '../voice/voice-control.service';

/** What a person is asked on arrival: whether they want the assistant, or only for the microphone. */
export type Question = 'welcome' | 'microphone';

@Injectable({ providedIn: 'root' })
export class SpeechDetail {
  private readonly key = 'sensepath.detail';
  readonly detailed = signal(load(this.key) !== 'short');
  choose(full: boolean): void {
    this.detailed.set(full);
    save(this.key, full ? 'full' : 'short');
  }
}

const STATE_KEY = 'sensepath.assistant';
const HINT_KEY = 'sensepath.assistantHint';
/** Kept until the tab is closed: a guest who has chosen is not asked again on a reload of a form. */
const VISIT_KEY = 'sensepath.visit';
/** Browsers do not take these keys for a wish to use the page and keep it silent. */
const IDLE_KEYS = ['Escape', 'Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock'];
/** A voice that works starts within this time. */
const START_MS = 3000;

/**
 * The voice assistant as one thing with one switch: it reads the site aloud and listens to the
 * person. A guest is asked on every visit whether to go on with it, and only then it asks for the
 * microphone. It is silent for those who do not want it until they turn it on themselves.
 */
@Injectable({ providedIn: 'root' })
export class AssistantSwitch {
  private readonly auth = inject(AuthService);
  private readonly input = inject(SPEECH_INPUT);
  private readonly output = inject(SPEECH_OUTPUT);
  private readonly narrator = inject(Narrator);
  private readonly voice = inject(VoiceControlService);
  private readonly screen = inject(Screen);
  private readonly i18n = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly openPage = inject(OpenPage);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly isTouch = inject(TOUCH_ONLY);
  /** Tells how to answer the first question. */
  readonly howToChoose = this.isTouch ? 'howToChooseTouch' : 'howToChoose';
  /** Tells how to make a silent browser speak. */
  readonly howToWake = this.isTouch ? 'pressKeyTouch' : 'pressKey';
  readonly howToAllow = this.isTouch ? 'askMicrophoneTouch' : 'askMicrophone';

  private readonly question = signal<Question | null>(null);
  private readonly isBlocked = signal(false);
  private readonly isMute = signal(false);
  /** Every answer of the person makes older questions pointless. */
  private turn = 0;
  private arrived = false;
  /** Null until the first mode of the visit is known. */
  private isAway: boolean | null = null;
  private path = '';
  private readonly detail = inject(SpeechDetail);

  /** Those who see the screen at their work do without it. */
  readonly offered = computed(() => assistantIn(this.auth.mode()));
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
    const cancel = () => {
      this.turn++;
      this.isMute.set(false);
    };
    const typing = (event: Event) => {
      if (
        event.target instanceof HTMLInputElement &&
        event.target.type === 'email' &&
        !this.narrator.isHandled(event.target)
      )
        cancel();
    };
    this.document.addEventListener('input', typing, true);
    this.destroyRef.onDestroy(() => this.document.removeEventListener('input', typing, true));
    this.voice.dismissed.pipe(takeUntilDestroyed()).subscribe(() => this.turnOff());
    this.router.events
      .pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.onPage());
    effect(() => {
      const offered = this.offered();
      untracked(() => (offered ? this.comeBack() : this.stepAside()));
    });
  }

  /** The button and the space bar held for a second. */
  toggle(): void {
    if (!this.offered()) {
      return;
    }
    if (this.question() !== null) {
      this.accept();
    } else if (this.on()) {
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
    void this.voice.tell(this.t(this.isTouch ? 'offTouch' : 'off'));
  }

  /** The person does not want it now; the site says nothing more. */
  refuse(): void {
    this.next();
    this.silence();
  }

  /** Accepting the welcome enables voice control without changing the chosen reader. */
  accept(): void {
    void this.start(true);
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

  /** Control: the greeting stops, but the question stays on the page. */
  hush(): void {
    if (this.question() !== null) {
      this.turn++;
      this.isMute.set(false);
    }
    this.voice.silence();
  }

  /** In another mode the site works without a voice, and what the person has chosen is kept for the way back. */
  private stepAside(): void {
    const wasHere = this.isAway === false && this.on();
    this.next();
    this.voice.stop();
    this.narrator.pause(true);
    this.isAway = true;
    if (wasHere) {
      const [mode, user] = [this.auth.mode(), 'user'].map((m) => this.i18n.translate(`roles.${m}`));
      void this.voice.tell(this.i18n.translate('assistantSwitch.notHere', { mode, user }));
    }
  }

  private comeBack(): void {
    const isBack = this.isAway === true;
    this.isAway = false;
    if (!isBack) {
      return;
    }
    this.narrator.pause(false);
    if (this.auth.isAuthenticated()) {
      void this.arrive();
    } else {
      // The account has just been left, and the page may say so: the next one greets.
      this.arrived = false;
    }
  }

  private onPage(): void {
    const path = screenOf(this.router.url);
    if (!this.arrived) {
      this.arrived = true;
      this.path = path;
      void this.arrive();
    } else if (path !== this.path) {
      this.path = path;
      if (this.narrator.on()) {
        void this.tellPage();
      }
    }
  }

  /** The first page of a visit. */
  private async arrive(): Promise<void> {
    if (!this.offered()) {
      return;
    }
    const state = load(STATE_KEY);
    const isGuest = !this.auth.isAuthenticated();
    if (isGuest && (this.openPage.id() === 'home' || load(VISIT_KEY, sessionStorage) === null)) {
      await this.greet();
      return;
    }
    if (state !== 'on' && this.narrator.on()) {
      // They have chosen reading alone, without the microphone.
      const first = this.next();
      await this.sayFirst(first, await this.pageNow());
      return;
    }
    if (state === 'off') {
      return;
    }
    if (state === null && !this.narrator.hasOwnReader()) {
      await this.greet();
      return;
    }
    const turn = this.next();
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
    if (access !== 'ask') {
      if (access === 'granted') {
        this.voice.start();
      }
      const page = await this.pageNow();
      await this.sayFirst(turn, page);
      return;
    }
    this.question.set('microphone');
    await this.sayFirst(turn, this.t(this.howToAllow), true);
    if (turn === this.turn) {
      await this.openMicrophone(turn, true);
    }
  }

  /** The question is on the screen for everybody and is said, unless their own reader says it. */
  private async greet(): Promise<void> {
    const turn = this.next();
    this.question.set('welcome');
    if (this.narrator.hasOwnReader()) {
      return;
    }
    this.narrator.set(true);
    this.pageIsKnown();
    const words = ['welcome', this.howToChoose].map((key) => this.t(key));
    await this.sayFirst(turn, words.join(' '));
  }

  /** With `readAnyway` the site is read also to those who do not give the microphone. */
  private async start(readAnyway: boolean): Promise<void> {
    const turn = this.next();
    this.narrator.stop();
    if (!this.input.supported) {
      this.begin(this.t('cannotListen'));
      return;
    }
    const isAsked = (await this.input.access()) === 'ask';
    if (isAsked && turn === this.turn) {
      // The question of the browser comes at once; how to answer it is said meanwhile.
      void this.voice.tell(this.t(this.howToAllow));
    }
    if (turn === this.turn) {
      await this.openMicrophone(turn, readAnyway);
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
        this.begin();
        break;
      case 'missing':
        this.begin(this.t('noMicrophone'));
        break;
      case 'denied':
        if (readAnyway) {
          this.begin(this.t(this.isTouch ? 'readOnlyTouch' : 'readOnly'));
          return;
        }
        this.next();
        this.silence();
        this.isBlocked.set(true);
        void this.voice.tell(this.t('denied'));
    }
  }

  private begin(status = ''): void {
    this.next();
    save(STATE_KEY, 'on');
    if (this.narrator.hasOwnReader()) {
      void this.voice.tell(status || this.t('listening'));
      return;
    }
    this.narrator.set(true);
    void this.tellPage(status, true);
  }

  private async tellPage(status = '', starting = false): Promise<void> {
    const turn = this.turn;
    const parts = await this.pageNow();
    if (turn !== this.turn || !parts.length || !this.narrator.on()) return;
    if (starting && this.voice.listening() && this.narrator.voiceMissing()) {
      await this.narrator.sayNoVoice();
      return;
    }
    if (status) void this.narrator.say(status, { once: true });
    // The guide of the first field is long, so how to interrupt it is told before.
    const field = this.document.activeElement;
    const isHintFirst = starting && field !== null && isTextField(field);
    if (isHintFirst) {
      if (!status) this.narrator.stop();
      this.offerHint();
    }
    void this.narrator.sayParts(parts, !!status || isHintFirst);
    if (starting && !isHintFirst) this.offerHint();
  }

  /** Remember the hint only if it was heard, even when the first visit ended on a key press. */
  private offerHint(): void {
    const listening = this.voice.listening();
    if (!listening && this.isTouch) return;
    const key = !listening ? 'hintKeys' : this.isTouch ? 'hintTouch' : 'hintVoice';
    const storageKey = `${HINT_KEY}.${key}`;
    if (load(storageKey)) return;
    const button = this.isTouch ? this.screen.keyed()[0] : undefined;
    const hint = button
      ? this.i18n.translate('assistantSwitch.hintTouchExample', { name: nameOf(button) })
      : this.t(key);
    const turn = this.turn;
    void this.narrator.say(hint, { wait: true, once: true }).then(() => {
      if (turn === this.turn && this.narrator.wasHeard(hint)) save(storageKey, 'heard');
    });
  }

  private silence(): void {
    save(STATE_KEY, 'off');
    this.voice.stop();
    this.narrator.set(false);
    this.voice.silence();
  }

  private next(): number {
    if (this.question() !== null) {
      save(VISIT_KEY, 'greeted', sessionStorage);
    }
    this.question.set(null);
    this.isBlocked.set(false);
    this.isMute.set(false);
    return ++this.turn;
  }

  /** Puts the focus where the screen starts and returns its words; empty when it is gone already. */
  private async pageNow(): Promise<string[]> {
    const { path } = this;
    const turn = this.turn;
    this.pageIsKnown();
    await this.screen.settled();
    if (turn !== this.turn || path !== this.path || this.destroyRef.destroyed) {
      return [];
    }
    const start = this.screen.beginning();
    if (start && !this.screen.controls().some((el) => el === this.document.activeElement)) {
      this.narrator.handle(start);
      start.focus();
    }
    const asks =
      start && isTextField(start) && this.document.activeElement === start
        ? await this.ask(start as TextField)
        : null;
    if (turn !== this.turn || path !== this.path) return [];
    return this.screen.opening(this.detail.detailed(), asks === null ? undefined : () => asks);
  }

  /** Starts writing down what the person says; null when nobody listens. */
  private async ask(field: TextField): Promise<string | null> {
    // Some fields listen by themselves.
    if (!field.matches('[data-own-voice]')) return this.voice.ask(field);
    const action = this.voice.listening() ? 'sayWords' : 'typeWords';
    const key = this.isTouch ? `${action}Touch` : action;
    return this.i18n.translate(`code.${key}`, { name: nameOf(field) });
  }

  /** Every navigation puts the title into the live region; it is not to be said once more. */
  private pageIsKnown(): void {
    this.narrator.willBeAnnounced(this.i18n.translate(`pages.${this.openPage.id()}`));
  }

  /**
   * Browsers may keep a page silent until the person presses a key or clicks, and some do not say
   * so. The words are said at once and, if nobody could hear them, again at the first key.
   */
  private async sayFirst(turn: number, text: string | string[], firm = false): Promise<void> {
    if (!this.output.supported) {
      return;
    }
    const speak = async () => {
      const found = await this.narrator.findVoice();
      if (turn === this.turn) {
        if (!found) await this.narrator.sayNoVoice();
        else if (typeof text === 'string') await this.narrator.say(text, { firm });
        else await this.narrator.sayParts(text);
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

  private t(key: string): string {
    return this.i18n.translate(`assistantSwitch.${key}`);
  }
}

function load(key: string, storage = localStorage): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function save(key: string, value: string, storage = localStorage): void {
  try {
    storage.setItem(key, value);
  } catch {
    // Storage may be blocked (private mode); the assistant then asks again after a reload.
  }
}
