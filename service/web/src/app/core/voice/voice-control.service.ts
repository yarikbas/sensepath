import {
  DOCUMENT,
  DestroyRef,
  Injectable,
  Injector,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TranslocoService } from '@jsverse/transloco';
import { Subscription } from 'rxjs';
import { Assistant } from '../assistant/assistant';
import { Area, canOpen, keepsOnlyItems, modesWith } from '../auth/access';
import { AuthService } from '../auth/auth.service';
import { Narrator } from '../narrator/narrator';
import type { TextField } from '../dictation/fields';
import type { PageVoice } from '../dictation/page-voice';
import { SPEECH_INPUT, SPEECH_OUTPUT, speechLang } from './speech';
import { VoiceCommandMatcher, normalizeTranscript } from './voice-command-matcher';

export type VoiceCommandId =
  | 'home'
  | 'profile'
  | 'datasets'
  | 'training'
  | 'models'
  | 'settings'
  | 'devices'
  | 'packages'
  | 'billing'
  | 'support'
  | 'mode'
  | 'login'
  | 'register'
  | 'help'
  | 'readPage'
  | 'narrationOn'
  | 'narrationOff'
  | 'logout'
  | 'stop'
  | 'assistant'
  | 'hint'
  | 'nextStep'
  | 'go';

const PAGES: Partial<Record<VoiceCommandId, string>> = {
  home: '/',
  profile: '/profile',
  datasets: '/datasets',
  training: '/training',
  models: '/models',
  settings: '/settings',
  devices: '/devices',
  packages: '/packages',
  billing: '/billing',
  support: '/support',
  mode: '/settings/mode',
  login: '/login',
  register: '/register',
};

/** Pages that only some modes have. */
const AREAS: Partial<Record<VoiceCommandId, Area>> = {
  datasets: 'datasets',
  training: 'training',
  models: 'models',
  settings: 'settings',
  devices: 'devices',
  packages: 'packages',
  billing: 'billing',
  support: 'support',
};

const NOTICE_KEY = 'sensepath.voiceNotice';

/** A text this long takes long enough to read that a person may want to stop it. */
const LONG_TEXT = 100;

/**
 * Lets the open page understand its own phrases (e.g. "гучність 60" on the settings page).
 * Returns the text to say, or null when the phrase is not for this page.
 */
export type PageVoiceHandler = (transcript: string) => string | null;

/**
 * Site-wide voice control: listens through the SpeechInput port, matches phrases from the
 * current language file and answers both through the screen reader (aria-live) and SpeechOutput.
 */
@Injectable({ providedIn: 'root' })
export class VoiceControlService {
  private readonly input = inject(SPEECH_INPUT);
  private readonly output = inject(SPEECH_OUTPUT);
  private readonly narrator = inject(Narrator);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly assistant = inject(Assistant);
  private readonly i18n = inject(TranslocoService);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly document = inject(DOCUMENT);

  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  private readonly isActive = signal(false);
  private readonly pageVoice = signal<PageVoice | null>(null);
  /** The microphone was turned on for one field and goes off with it. */
  private forField = false;
  /** The field waits for the agreement to use the microphone. */
  private wanted: TextField | null = null;
  private readonly isNotice = signal(false);
  private readonly isReading = signal(false);
  private phrase = 0;
  private subscription: Subscription | null = null;
  private pageHandler: PageVoiceHandler | null = null;

  readonly active = this.isActive.asReadonly();
  readonly supported = this.input.supported;
  /** The field that takes the dictation now. */
  readonly dictating = computed(() => this.pageVoice()?.field() ?? null);
  /** The person is being told who recognises speech; the microphone is still off. */
  readonly notice = this.isNotice.asReadonly();
  /** A long text is being read aloud and can be stopped with {@link silence}. */
  readonly reading = this.isReading.asReadonly();

  /** Called by a page when it opens; call the returned function when it closes. */
  setPageHandler(handler: PageVoiceHandler): () => void {
    this.pageHandler = handler;
    return () => {
      if (this.pageHandler === handler) {
        this.pageHandler = null;
      }
    };
  }

  /** The first time ever it only explains where the sound goes; the second press is the agreement. */
  toggle(): void {
    if (this.isActive()) {
      this.stop();
    } else if (this.input.supported && !this.isNotice() && !this.noticeSeen()) {
      this.isNotice.set(true);
      this.say(this.t('voice.notice'));
    } else {
      if (this.isNotice()) {
        this.rememberNotice();
      }
      if (this.wanted) {
        const field = this.wanted;
        this.isNotice.set(false);
        void this.dictate(field);
      } else {
        this.start();
      }
    }
  }

  /** Dictation into one field; the second call for the same field ends it. */
  async dictate(field: TextField): Promise<void> {
    if (!this.input.supported) {
      this.say(this.t('voice.unsupported'));
      return;
    }
    if (!this.noticeSeen()) {
      this.wanted = field;
      this.isNotice.set(true);
      this.say(this.t('voice.notice'));
      return;
    }
    this.wanted = null;
    const page = await this.loadPageVoice();
    if (!page) {
      return;
    }
    if (this.dictating() === field) {
      page.end();
      this.say(this.t('dictation.done'));
      this.finishField();
      return;
    }
    if (!this.isActive()) {
      this.forField = true;
      this.listen();
    }
    this.say(page.begin(field));
  }

  /** Stops reading aloud and goes on listening; closes the notice without turning the microphone on. */
  silence(): void {
    this.isNotice.set(false);
    this.wanted = null;
    this.isReading.set(false);
    this.narrator.stop();
  }

  start(): void {
    if (this.isActive()) {
      return;
    }
    if (!this.input.supported) {
      this.say(this.t('voice.unsupported'));
      return;
    }
    this.isNotice.set(false);
    void this.loadPageVoice();
    this.listen();
    this.say(this.t('voice.listening'));
  }

  private listen(): void {
    this.isActive.set(true);
    this.narrator.followVoiceControl(true);
    this.subscription = this.input.listen(this.lang()).subscribe({
      next: (text) => this.handle(text),
      error: () => {
        this.turnOff();
        this.say(this.t('voice.failed'));
      },
    });
  }

  stop(): void {
    if (this.isActive()) {
      this.turnOff();
      this.say(this.t('voice.stopped'));
    }
  }

  private turnOff(): void {
    this.subscription?.unsubscribe();
    this.subscription = null;
    this.forField = false;
    this.pageVoice()?.end();
    this.isActive.set(false);
    this.narrator.followVoiceControl(false);
  }

  private finishField(): void {
    if (this.forField) {
      this.turnOff();
    }
  }

  /** Loaded with the microphone: most people never need it. */
  private async loadPageVoice(): Promise<PageVoice | null> {
    const { PageVoice } = await import('../dictation/page-voice');
    if (this.destroyRef.destroyed) {
      return null;
    }
    const page = this.injector.get(PageVoice);
    this.pageVoice.set(page);
    return page;
  }

  private handle(transcript: string): void {
    const phrases = this.i18n.translateObject('voice.commands') as Record<VoiceCommandId, string[]>;
    if (this.output.isSpeaking()) {
      // Most likely our own voice coming back through the microphone. Only a lone "стоп" gets through.
      if (phrases.stop.includes(normalizeTranscript(transcript))) {
        this.silence();
      }
      return;
    }
    if (this.narrator.isEcho(transcript)) {
      return;
    }
    this.narrator.noteCommand();
    // "Як навчити модель" holds the command "навчити модель", so questions go first. But a field
    // takes every word that is dictated into it.
    const answer =
      (this.dictating() ? null : this.assistant.answerAloud(transcript)) ??
      this.pageVoice()?.handle(transcript) ??
      this.pageHandler?.(transcript) ??
      null;
    if (answer !== null) {
      if (answer) {
        this.say(answer);
      }
      if (!this.dictating()) {
        this.finishField();
      }
      return;
    }
    const { go, ...commands } = phrases;
    // Only the bare word: "перейти в моделі" names its page itself.
    if (go.includes(normalizeTranscript(transcript))) {
      this.goToOffered();
      return;
    }
    const command = new VoiceCommandMatcher<VoiceCommandId>(commands).match(transcript);
    const page = command ? PAGES[command] : undefined;

    if (command && page) {
      const name = this.t(`pages.${this.wording(command)}`);
      const area = AREAS[command];
      // A guest goes on to the login page and from there to the page.
      if (area && this.auth.isAuthenticated() && !canOpen(this.auth, area)) {
        const modes = modesWith(this.auth, area).map((m) => this.t(`roles.${m}`));
        this.say(this.t('voice.notForYou', { page: name, modes: modes.join(', ') }));
        return;
      }
      void this.router.navigateByUrl(page);
      this.say(this.t('voice.opening', { page: name }));
      return;
    }
    switch (command) {
      case 'help':
        this.say(`${this.t('dictation.help')} ${this.help(phrases)}`);
        break;
      case 'readPage':
        this.readPage();
        break;
      case 'narrationOn':
        void this.narrator.turnOn();
        break;
      case 'narrationOff':
        this.narrator.turnOff();
        break;
      case 'logout':
        // The microphone may hear a screen reader say "Вийти, кнопка", so only the bare command counts.
        if (!phrases.logout.includes(normalizeTranscript(transcript))) {
          this.say(this.t('voice.logoutAlone'));
          break;
        }
        void this.auth.logout().then(() => this.router.navigateByUrl('/'));
        this.say(this.t('app.loggedOut'));
        break;
      case 'stop':
        this.stop();
        break;
      case 'assistant':
        void this.assistant.open();
        break;
      case 'hint':
        this.say(this.assistant.hintAloud());
        break;
      case 'nextStep':
        void this.assistant.nextStepAloud().then((step) => this.say(step));
        break;
      default:
        this.say(this.notUnderstood(transcript));
    }
  }

  private notUnderstood(transcript: string): string {
    const { answered, text } = this.assistant.guessAloud(transcript);
    return answered
      ? text
      : `${this.t('voice.notUnderstood', { text: transcript.trim() })} ${text}`.trim();
  }

  private goToOffered(): void {
    const page = this.assistant.takePage();
    if (page) {
      void this.router.navigateByUrl(page.path);
    }
    this.say(page ? this.t('voice.opening', { page: page.title }) : this.t('assistant.nowhere'));
  }

  /** Only what the current mode can open and do. */
  private help(phrases: Record<VoiceCommandId, string[]>): string {
    const signedIn = this.auth.isAuthenticated();
    const pages = (Object.keys(PAGES) as VoiceCommandId[]).filter((command) => {
      const area = AREAS[command];
      if (area) {
        return signedIn && canOpen(this.auth, area);
      }
      return command === 'home' || signedIn === (command === 'profile' || command === 'mode');
    });
    const commands: VoiceCommandId[] = [
      ...pages,
      'readPage',
      'narrationOn',
      'narrationOff',
      ...(signedIn ? (['logout'] as const) : []),
      'stop',
    ];
    const list = commands.map((c) =>
      this.wording(c) === 'items' ? this.t('voice.itemsCommand') : phrases[c][0],
    );
    return [
      this.t('voice.help', { commands: list.join(', ') }),
      ...(pages.includes('settings') ? [this.t('voice.helpSettings')] : []),
      this.t('voice.helpAssistant'),
      this.t('voice.helpStop'),
    ].join(' ');
  }

  private wording(command: VoiceCommandId): string {
    return command === 'datasets' && keepsOnlyItems(this.auth) ? 'items' : command;
  }

  /** Not announced as well when the browser can speak: the screen reader reads the page by itself. */
  private readPage(): void {
    const main = this.document.getElementById('main-content');
    const text = (main ? this.textOf(main) : '')
      .trim()
      .replace(/([^\s.,:;!?…])\s*\n\s*/g, '$1. ')
      .replace(/\s+/g, ' ')
      // The name of a list and its chosen option stand on separate lines but belong together.
      .replace(/\. ?: /g, ': ');
    if (this.output.supported && !this.narrator.ownReader()) {
      this.speak(text);
    } else {
      this.say(text);
    }
  }

  /**
   * The text of a list is every option in it: twelve joystick lists would be read as 144 gestures.
   * So a copy of the page is read where each list has only its chosen option. The copy has to be
   * on the page for a moment: `innerText` needs the layout.
   */
  private textOf(main: HTMLElement): string {
    const lists = main.querySelectorAll('select');
    if (lists.length === 0) {
      return main.innerText ?? main.textContent ?? '';
    }
    const copy = main.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('img').forEach((image) => image.remove());
    copy.querySelectorAll('select').forEach((list, i) => {
      const chosen = this.document.createElement('span');
      chosen.textContent = `: ${lists[i].selectedOptions[0]?.text ?? ''}. `;
      list.replaceWith(chosen);
    });
    copy.classList.add('cdk-visually-hidden');
    main.after(copy);
    const text = copy.innerText ?? copy.textContent ?? '';
    copy.remove();
    return text;
  }

  private say(text: string): void {
    this.narrator.willBeAnnounced(text);
    void this.announcer.announce(text);
    this.speak(text);
  }

  /** A screen reader reads the announcement, so the site itself keeps silent next to it. */
  private speak(text: string): void {
    if (this.narrator.ownReader()) {
      return;
    }
    const phrase = ++this.phrase;
    this.isReading.set(this.output.supported && text.length > LONG_TEXT);
    void this.narrator.say(text).then(() => {
      if (phrase === this.phrase) {
        this.isReading.set(false);
      }
    });
  }

  private noticeSeen(): boolean {
    try {
      return localStorage.getItem(NOTICE_KEY) !== null;
    } catch {
      return false;
    }
  }

  private rememberNotice(): void {
    try {
      localStorage.setItem(NOTICE_KEY, 'seen');
    } catch {
      // Storage may be blocked (private mode); the notice then comes again after a reload.
    }
  }

  private t(key: string, params?: Record<string, unknown>): string {
    return this.i18n.translate(key, params);
  }

  private lang(): string {
    return speechLang(this.i18n.getActiveLang());
  }
}
