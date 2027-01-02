import {
  DOCUMENT,
  DestroyRef,
  Injectable,
  Injector,
  computed,
  inject,
  signal,
} from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TranslocoService } from '@jsverse/transloco';
import { Subject, Subscription } from 'rxjs';
import { Assistant } from '../assistant/assistant';
import { AuthService } from '../auth/auth.service';
import { SiteLanguage } from '../i18n/site-language';
import { Narrator } from '../narrator/narrator';
import { TOUCH_ONLY } from '../ui/touch';
import { News } from '../news/news.service';
import { OWN_VOICE, type TextField, buttonsOf, isShown, workingArea } from '../dictation/fields';
import type { PageVoice } from '../dictation/page-voice';
import { Back } from '../screens/back';
import { OpenPage, PAGES, PageId, canSee, modesOf, pageFor, screenOf } from '../site-map/site-map';
import { SPEECH_INPUT, SPEECH_OUTPUT, speechLang } from './speech';
import { closestCommand } from './closest-command';
import { HeardRules, mendHeard } from './mend-heard';
import { CommandMeaning } from './meaning/command-meaning';
import { VoiceCommandMatcher, normalizeTranscript } from './voice-command-matcher';

/** A command is a page to open or one of these things to do. */
type Action =
  | 'repeat'
  | 'help'
  | 'rules'
  | 'more'
  | 'overview'
  | 'readPage'
  | 'narrationOn'
  | 'narrationOff'
  | 'logout'
  | 'stop'
  | 'assistantOff'
  | 'assistant'
  | 'hint'
  | 'nextStep'
  | 'news'
  | 'go'
  | 'language';

type VoiceCommandId = PageId | Action;
type Phrases = Record<VoiceCommandId, string[]>;

/** These change how the site works or end the session, so a phrase that is only alike is asked about. */
const ASKED_ABOUT: readonly VoiceCommandId[] = [
  'logout',
  'assistantOff',
  'language',
  'narrationOn',
  'narrationOff',
];

/** Somebody who cannot see must not lose the voice because of a guess by meaning. */
const NEVER_BY_MEANING: readonly string[] = ['narrationOn', 'narrationOff', 'assistantOff'];

/** A short command that has not changed for so long is over: a browser may say so much later or never. */
const STEADY_MS = 700;
/** A phrase that began longer ago has been lost on the way. */
const UNFINISHED_MS = 4_000;

/** Commands for the fields of the page that may also be said in other words. */
const PAGE_COMMANDS = ['form', 'where'] as const;
type PageCommand = (typeof PAGE_COMMANDS)[number];

const isPageCommand = (id: string): id is PageCommand =>
  (PAGE_COMMANDS as readonly string[]).includes(id);

const isPage = (command: VoiceCommandId): command is PageId => Object.hasOwn(PAGES, command);

const NOTICE_KEY = 'sensepath.voiceNotice';

/** With this many words about something else a phrase does not ask for a page it mentions. */
const MOST_ASIDE = 3;

/** A text this long takes long enough to read that a person may want to stop it. */
const LONG_TEXT = 100;
/** A run of focus changes is one turn, even if a short phrase ends between two keys. */
const READY_DELAY_MS = 120;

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
  private readonly isTouch = inject(TOUCH_ONLY);
  private readonly rules = `assistantSwitch.${this.isTouch ? 'rulesTouch' : 'rules'}`;
  private readonly input = inject(SPEECH_INPUT);
  private readonly output = inject(SPEECH_OUTPUT);
  private readonly narrator = inject(Narrator);
  private readonly meaning = inject(CommandMeaning);
  private readonly router = inject(Router);
  private readonly siteLanguage = inject(SiteLanguage);
  private readonly auth = inject(AuthService);
  private readonly assistant = inject(Assistant);
  private readonly i18n = inject(TranslocoService);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly document = inject(DOCUMENT);
  private readonly openPage = inject(OpenPage);
  private readonly back = inject(Back);

  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  private readonly isActive = signal(false);
  private readonly pageVoice = signal<PageVoice | null>(null);
  /** The microphone was turned on for one field and goes off with it. */
  private readonly forField = signal(false);
  /** That field, when its page understands the words itself. */
  private readonly ownField = signal<TextField | null>(null);
  /** The field waits for the agreement to use the microphone. */
  private wanted: TextField | null = null;
  private readonly isNotice = signal(false);
  private readonly isReading = signal(false);
  private phrase = 0;
  /** Phrases in a row that nobody has understood. */
  private promptedFor: HTMLElement | null = null;
  private missed = 0;
  /** Grows with everything that makes an answer still being looked for out of date. */
  private turn = 0;
  private cueTimer?: ReturnType<typeof setTimeout>;
  private captured = false;
  private capturing = false;
  private readyPending = false;
  private subscription: Subscription | null = null;
  /** A phrase that began while the site was silent, so it is the person's. */
  private begun: { said: string; at: number } | null = null;
  private steadyTimer?: ReturnType<typeof setTimeout>;
  /** How many times the recognition was started anew. */
  private forgets = 0;
  /** Carried out before the browser has called it finished. */
  private taken: { said: string; at: number } | null = null;
  private pageHandler: PageVoiceHandler | null = null;
  private lastAnnouncement = '';

  readonly active = this.isActive.asReadonly();
  /** Listens to everything the person says, not only for one field. */
  readonly listening = computed(() => this.isActive() && !this.forField());
  /** The person has asked by voice to turn the whole assistant off. */
  readonly dismissed = new Subject<void>();
  readonly supported = this.input.supported;
  /** The field that takes the dictation now. */
  readonly dictating = computed(() => this.pageVoice()?.field() ?? null);
  /** The person is being told who recognises speech; the microphone is still off. */
  readonly notice = this.isNotice.asReadonly();
  /** A long text is being read aloud and can be stopped with {@link silence}. */
  readonly reading = this.isReading.asReadonly();

  /** What is said now goes into this field, so its microphone is shown as working. */
  hears(field: TextField): boolean {
    if (this.dictating() === field) return true;
    return field.matches(OWN_VOICE) && (this.listening() || this.ownField() === field);
  }

  /** The person is in another window: a bare number may be for that one. */
  private isAway = false;

  constructor() {
    // Only a hidden page stops listening: the browser's own prompt or another window takes the focus too, and a
    // person who only speaks to the site could not turn the microphone back on.
    const interrupt = () => {
      this.isAway = true;
      this.pageVoice()?.interrupt();
    };
    const comeBack = () => (this.isAway = false);
    const visibility = () => {
      if (this.document.hidden) {
        this.turn++;
        this.captured = false;
        this.capturing = false;
        this.readyPending = false;
        clearTimeout(this.cueTimer);
        this.subscription?.unsubscribe();
        this.subscription = null;
        this.dropUnfinished();
        interrupt();
      } else if (this.isActive() && !this.subscription) {
        this.listen();
      }
    };
    this.document.addEventListener('visibilitychange', visibility);
    const window = this.document.defaultView;
    window?.addEventListener('blur', interrupt);
    window?.addEventListener('focus', comeBack);
    this.destroyRef.onDestroy(() => {
      this.document.removeEventListener('visibilitychange', visibility);
      window?.removeEventListener('blur', interrupt);
      window?.removeEventListener('focus', comeBack);
    });
    // What the microphone has heard while the site was speaking is the site itself.
    this.destroyRef.onDestroy(() => {
      clearTimeout(this.cueTimer);
      clearTimeout(this.steadyTimer);
    });
    this.narrator.ended.pipe(takeUntilDestroyed()).subscribe((ready) => {
      if (this.isActive() && !this.hasBegun) {
        this.dropUnfinished();
        this.forgets++;
        this.input.forget();
      }
      this.readyPending = ready && this.isActive();
      this.scheduleCue();
    });
    this.input.unrecognized?.pipe(takeUntilDestroyed()).subscribe(() => {
      const field = this.dictating();
      if (
        field &&
        this.isActive() &&
        this.promptedFor !== field &&
        !this.output.isSpeaking() &&
        !this.pageVoice()?.waiting
      ) {
        this.promptedFor = field;
        void this.tell(this.t('voice.emptySpeech'));
      }
    });
    this.input.unfinished.pipe(takeUntilDestroyed()).subscribe((text) => {
      this.stopOn(text);
      this.noteUnfinished(text);
    });
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationStart && screenOf(event.url) !== screenOf(this.router.url)) {
        this.dropQuestion();
      }
    });
  }

  /** The person has gone on to another page: a question about the old one would only confuse. */
  private dropQuestion(): void {
    this.turn++;
    this.lastAnnouncement = '';
    this.narrator.stop();
    this.pageVoice()?.forget();
    // The field stays behind with its page, and so does a microphone turned on for it alone.
    if (this.forField()) this.stop();
  }

  /** Called by a page when it opens; call the returned function when it closes. */
  setPageHandler(handler: PageVoiceHandler): () => void {
    this.pageHandler = handler;
    return () => {
      if (this.pageHandler === handler) {
        this.pageHandler = null;
      }
    };
  }

  /** The person knows who recognises speech and wants to dictate. */
  agree(): void {
    this.rememberNotice();
    this.isNotice.set(false);
    if (this.wanted) {
      void this.dictate(this.wanted);
    }
  }

  /** Dictation into one field; the second call for the same field ends it. */
  async dictate(field: TextField): Promise<void> {
    this.turn++;
    if (!this.input.supported) {
      this.tell(this.t('voice.unsupported'));
      return;
    }
    if (!this.noticeSeen() && !(this.isNotice() && this.wanted === field)) {
      this.wanted = field;
      this.isNotice.set(true);
      this.tell(this.t('voice.notice'));
      return;
    }
    if (this.isNotice()) {
      this.rememberNotice();
      this.isNotice.set(false);
    }
    this.wanted = null;
    const page = await this.loadPageVoice();
    if (!page) {
      return;
    }
    if (this.dictating() === field) {
      this.tell(page.finishWithButton());
      if (!this.forField()) this.feedback('finished');
      this.finishField();
      return;
    }
    if (this.ownField() === field) {
      this.stop();
      this.tell(this.t('dictation.done'));
      return;
    }
    if (!this.isActive()) {
      this.forField.set(true);
      this.ownField.set(field.matches(OWN_VOICE) ? field : null);
      this.listen();
    }
    this.tell(page.begin(field, true));
  }

  /** Starts dictation into the field of a new screen; returns what to ask the person, or null. */
  async ask(field: TextField): Promise<string | null> {
    if (!this.listening()) {
      return null;
    }
    const turn = ++this.turn;
    const page = await this.loadPageVoice();
    return turn === this.turn ? (page?.begin(field) ?? null) : null;
  }

  /** Stops reading aloud and goes on listening; closes the notice without turning the microphone on. */
  silence(): void {
    this.turn++;
    this.pageVoice()?.stopQuestion();
    this.isNotice.set(false);
    this.wanted = null;
    this.isReading.set(false);
    this.narrator.stop(true);
    this.ownField.set(null);
    this.finishField();
  }

  /** Says nothing itself: whoever turns the microphone on tells why. */
  start(): void {
    this.isNotice.set(false);
    this.rememberNotice();
    this.forField.set(false);
    if (!this.input.supported) {
      return;
    }
    void this.meaning.prepare(this.i18n.getActiveLang(), this.examples());
    if (!this.isActive()) {
      void this.loadPageVoice();
      this.listen();
    }
  }

  private scheduleCue(): void {
    clearTimeout(this.cueTimer);
    if (!this.readyPending || !this.capturing) return;
    this.cueTimer = setTimeout(() => {
      if (
        !this.capturing ||
        !this.subscription ||
        this.document.hidden ||
        this.narrator.ownReader() ||
        this.narrator.speaking ||
        this.output.isSpeaking()
      )
        return;
      this.readyPending = false;
      this.output.cue?.(this.dictating() ? 'dictation' : 'ready');
    }, READY_DELAY_MS);
  }

  private feedback(kind: 'finished' | 'accepted'): void {
    // A final transcript can arrive after the browser has ended its audio stream.
    if (this.captured && !this.document.hidden && !this.narrator.ownReader()) {
      this.output.cue?.(kind);
    }
  }

  private listen(): void {
    this.promptedFor = null;
    this.isActive.set(true);
    this.narrator.followVoiceControl(true);
    if (this.document.hidden) return;
    this.readyPending = true;
    let candidates: string[] = [];
    this.subscription = this.input
      .listen(
        this.lang(),
        (open) => {
          if (open) this.captured = true;
          this.capturing = open;
          this.scheduleCue();
        },
        (first, alternatives) => {
          if (this.output.isSpeaking() || this.narrator.isEcho(first)) return first;
          candidates = alternatives;
          return this.pageVoice()?.selectTranscript(first, alternatives) ?? first;
        },
      )
      .subscribe({
        next: (text) => {
          const field = this.dictating();
          const alternatives = candidates;
          candidates = [];
          this.hear(text, alternatives);
          if (field && !this.dictating()) this.feedback('finished');
        },
        error: () => {
          const reason = this.forField() ? 'voice.failedField' : 'voice.failed';
          this.stop();
          this.tell(this.t(reason));
        },
      });
  }

  stop(): void {
    this.turn++;
    this.feedback('finished');
    this.captured = false;
    this.capturing = false;
    this.readyPending = false;
    this.dropUnfinished();
    clearTimeout(this.cueTimer);
    this.subscription?.unsubscribe();
    this.subscription = null;
    this.forField.set(false);
    this.ownField.set(null);
    this.pageVoice()?.end();
    this.isActive.set(false);
    this.narrator.followVoiceControl(false);
  }

  private finishField(): void {
    // Until the page has its words, the next ones are said without another press.
    if (this.ownField()?.isConnected && !this.ownField()?.value) return;
    if (this.forField() && !this.dictating() && !this.pageVoice()?.waiting) {
      this.stop();
    }
  }

  /** Loaded with the microphone: most people never need it. */
  private async loadPageVoice(): Promise<PageVoice | null> {
    const { PageVoice } = await import('../dictation/page-voice');
    if (this.destroyRef.destroyed) {
      return null;
    }
    const page = this.injector.get(PageVoice);
    if (this.pageVoice() !== page) {
      page.accepted
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.feedback('accepted'));
      this.pageVoice.set(page);
    }
    return page;
  }

  /** A finished phrase: the person's own, the site's or both together. */
  private hear(heard: string, alternatives: string[] = []): void {
    const said = normalizeTranscript(heard);
    const { taken } = this;
    const isOwn = this.hasBegun && this.isSame(this.begun!.said, said);
    this.dropUnfinished();
    if (taken && Date.now() - taken.at < UNFINISHED_MS && this.isSame(taken.said, said)) {
      return;
    }
    if (this.output.isSpeaking()) {
      const isHeardAlone = isOwn || (this.isWaiting && !this.isOwnWords(said));
      if (!this.goesOver(said) && (!isHeardAlone || !this.isExact(said))) {
        this.stopOn(heard);
        return;
      }
      this.narrator.stop(true);
    } else if (this.narrator.isEcho(heard)) {
      return;
    }
    this.handle(heard, alternatives);
  }

  /** "Далі" goes on at once also over the voice of the site, unless the site has just said it itself. */
  private goesOver(said: string): boolean {
    const words = this.i18n.translateObject('dictation.guideWords') as string[];
    return words.includes(said) && !this.dictating() && !this.narrator.hasJustSaid(said);
  }

  private get hasBegun(): boolean {
    return this.begun !== null && Date.now() - this.begun.at < UNFINISHED_MS;
  }

  /** The site has not finished but is silent: the person hears nothing and may well answer. */
  private get isWaiting(): boolean {
    return this.output.isWaiting?.() ?? false;
  }

  /** One word, such as a digit, is rather an answer than an echo of a whole phrase. */
  private isOwnWords(said: string): boolean {
    return said.includes(' ') && this.narrator.isSaying(said);
  }

  private noteUnfinished(text: string): void {
    const said = normalizeTranscript(text);
    if (this.taken || this.begun?.said === said) return;
    clearTimeout(this.steadyTimer);
    const isSpoken = this.output.isSpeaking() && !(this.isWaiting && !this.isOwnWords(said));
    // Words of the site have joined those of the person, or it is an echo from the beginning.
    if (isSpoken || this.narrator.isEcho(text)) {
      this.begun = null;
      return;
    }
    this.begun = { said, at: Date.now() };
    if (!this.isShort(said)) return;
    this.steadyTimer = setTimeout(() => {
      const { forgets } = this;
      this.hear(text);
      // Otherwise the browser has thrown the phrase away and will not repeat it.
      if (forgets === this.forgets) this.taken = { said, at: Date.now() };
    }, STEADY_MS);
  }

  private dropUnfinished(): void {
    clearTimeout(this.steadyTimer);
    this.begun = this.taken = null;
  }

  /** The browser writes "два" at first and "2" in the end. */
  private isSame(first: string, last: string): boolean {
    const numbers = this.i18n.translateObject('dictation.numbers') as Record<string, number>;
    const [a, b] = [first, last].map((said) => `${numbers[said] ?? said}`);
    return a === b || b.startsWith(`${a} `);
  }

  /** A digit or "далі": nothing that could go on as another command. In a text it is only a word. */
  private isShort(said: string): boolean {
    if (this.dictating() || workingArea(this.document).querySelector(OWN_VOICE)) return false;
    const words = this.i18n.translateObject('dictation.guideWords') as string[];
    return words.includes(said) || (this.pageVoice()?.isNumber(said) ?? false);
  }

  /** The very words of a command, an answer or a button, so that no noise interrupts the site. */
  private isExact(said: string): boolean {
    const commands = this.i18n.translateObject('voice.commands') as Phrases;
    const answers = [
      ...(this.i18n.translateObject('voice.yesPhrases') as string[]),
      this.t('dictation.no'),
    ];
    const joined = (text: string) => normalizeTranscript(text).replaceAll(' ', '');
    return (
      this.isShort(said) ||
      answers.includes(said) ||
      wholeCommand(this.ofThisMode(commands), said) !== null ||
      buttonsOf(this.document, 'area').some(({ name }) => joined(name) === joined(said))
    );
  }

  private handle(heard: string, alternatives: string[] = []): void {
    const transcript = this.mended(heard);
    const phrases = this.i18n.translateObject('voice.commands') as Phrases;
    const said = normalizeTranscript(transcript);
    this.promptedFor = null;
    this.narrator.noteCommand();
    this.turn++;
    const missed = this.missed;
    this.missed = 0;
    // A field takes the words that fit it. Otherwise a phrase that is a command from the first to
    // the last word is one: "вибрати з наданих предметів" is a page, not an option.
    const page = this.pageVoice();
    if (phrases.stop.includes(said) && !this.dictating()) {
      this.silence();
      return;
    }
    const repeat = phrases.repeat.includes(said);
    // "Повтори" is for the site, so the person is with it again, whatever window has the focus.
    if (repeat) this.isAway = false;
    if (repeat && !this.dictating()) {
      this.repeat();
      return;
    }
    if (this.isAway && (!this.dictating() || page?.waiting) && page?.isNumber(said)) {
      // "Повтори" must tell the choices again, not this advice.
      this.tell(this.t('voice.away'), { aside: true });
      return;
    }
    const chosen = page?.answer(transcript) ?? null;
    if (chosen !== null) {
      if (chosen) {
        this.tell(chosen);
      }
      this.finishField();
      return;
    }
    // The guest page offers two actions even on touch screens, where no keyboard shortcuts are read.
    if (this.openPage.id() === 'home' && !this.auth.isAuthenticated()) {
      const numbers = this.i18n.translateObject('dictation.numbers') as Record<string, number>;
      const number = numbers[said] ?? Number(said);
      if (number === 1 || number === 2) {
        this.goTo(number === 1 ? 'login' : 'register');
        return;
      }
    }
    // On an email field, "read" means the address, even though it is also a page command.
    const address = page?.checkEmail(said, repeat);
    if (address) {
      this.tell(address);
      return;
    }
    const dictating = page?.takes(transcript) ?? false;
    const whole = dictating ? null : wholeCommand(this.ofThisMode(phrases), said);
    if (whole) {
      this.run(whole, said, phrases);
      this.finishField();
      return;
    }
    if (!dictating && this.runExample(said, phrases)) {
      this.finishField();
      return;
    }
    // "Як навчити модель" holds the command "навчити модель", so questions go first.
    const configuration = this.openPage.id() === 'configuration';
    const answer =
      (!dictating && configuration ? this.pageHandler?.(transcript) : null) ??
      (dictating || page?.isRequest(said)
        ? null
        : (this.details(said, phrases) ?? this.assistant.answerAloud(transcript))) ??
      page?.handle(transcript, alternatives) ??
      (configuration ? null : this.pageHandler?.(transcript)) ??
      page?.insist(transcript) ??
      null;
    if (answer !== null) {
      if (answer) {
        this.tell(answer);
      } else if (this.ownField()) {
        return;
      }
      this.finishField();
      return;
    }
    // Only the bare words: "перейти в моделі" names its page itself.
    const { go: _go, more: _more, ...rest } = phrases;
    const command =
      new VoiceCommandMatcher<VoiceCommandId>(this.ofThisMode(rest)).match(transcript) ??
      this.ofOtherModes(transcript, said, rest);
    if (command && this.isAside(command, said, phrases)) {
      this.tellAside(command, transcript, said, phrases, missed + 1);
    } else if (command) {
      this.run(command, said, phrases);
    } else if (this.suggestHere(said)) {
      // Asked already.
    } else if (!this.guess(said, rest, phrases)) {
      this.tellOrAsk(transcript, said, phrases, missed + 1);
    }
    this.finishField();
  }

  /** What was heard, with the known mistakes of the recognition put right. */
  private mended(heard: string): string {
    const text = mendHeard(heard, this.i18n.translateObject('voice.heard') as HeardRules);
    return text === heard || (this.pageVoice()?.isCommandHere(text) ?? true) ? text : heard;
  }

  /** The very words of a prepared example leave nothing to ask about. */
  private runExample(said: string, phrases: Phrases): boolean {
    const examples = this.i18n.translateObject('voice.examples') as Record<string, string[]>;
    // A language without examples gives back the name of the key.
    const found = Object.entries(examples).find(
      ([, list]) =>
        Array.isArray(list) && list.some((phrase) => normalizeTranscript(phrase) === said),
    );
    const id = found?.[0];
    // Logging out waits for its own bare word.
    if (!id || id === 'logout') {
      return false;
    }
    if (!isPageCommand(id) && !Object.hasOwn(this.ofThisMode(phrases), id)) {
      return false;
    }
    if (!isPageCommand(id)) {
      this.run(
        id as VoiceCommandId,
        isPage(id as VoiceCommandId) ? said : normalizeTranscript(phrases[id as VoiceCommandId][0]),
        phrases,
      );
      return true;
    }
    const answer = this.offerOf(id, phrases).take();
    if (answer) {
      this.tell(answer);
    }
    return true;
  }

  /** A page of somebody else ends the phrase: "відкрий огляд", but "історія платежів" is not "історія". */
  private ofOtherModes(
    transcript: string,
    said: string,
    rest: Partial<Phrases>,
  ): VoiceCommandId | null {
    const command = new VoiceCommandMatcher<VoiceCommandId>(rest).match(transcript);
    const isNamed = (phrase: string) => ` ${said}`.endsWith(` ${normalizeTranscript(phrase)}`);
    return command && isPage(command) && !rest[command]?.some(isNamed) ? null : command;
  }

  /** "Пристрій не бачить мої ключі" only mentions a page: most of its words are about something else. */
  private isAside(command: VoiceCommandId, said: string, phrases: Phrases): boolean {
    if (!isPage(command)) {
      return false;
    }
    const own = phrases[command]
      .map(normalizeTranscript)
      .filter((phrase) => ` ${said} `.includes(` ${phrase} `))
      .sort((a, b) => b.length - a.length)[0];
    const small = [
      ...(this.i18n.translateObject('assistant.fillerWords') as string[]),
      ...(this.i18n.translateObject('dictation.politeWords') as string[]),
    ];
    const others = ` ${said} `
      .replace(` ${own} `, ' ')
      .split(' ')
      .filter((word) => word && !small.includes(word));
    return others.length >= MOST_ASIDE;
  }

  /** Close questions if it was one; otherwise the page is offered, not opened. */
  private tellAside(
    command: VoiceCommandId,
    transcript: string,
    said: string,
    phrases: Phrases,
    missed: number,
  ): void {
    const { text } = this.assistant.guessAloud(transcript);
    if (text) {
      this.tell(this.notUnderstood(said, text, missed));
    } else if (!this.askWhich([command], phrases)) {
      this.run(command, said, phrases);
    }
  }

  /**
   * While the site speaks, nothing is written down and no command is taken but "стоп". The microphone
   * hears it after the words of the site, unless the site is just saying this word itself.
   */
  private stopOn(transcript: string): void {
    if (!this.output.isSpeaking()) {
      return;
    }
    const { stop } = this.i18n.translateObject('voice.commands') as Phrases;
    const said = normalizeTranscript(transcript);
    if (stop.some((w) => said === w || (said.endsWith(` ${w}`) && !this.narrator.isSaying(w)))) {
      this.silence();
    }
  }

  /** Nothing has the words of the phrase: a prepared answer, a command with this meaning or neither. */
  private tellOrAsk(transcript: string, said: string, phrases: Phrases, missed: number): void {
    const { answered, text } = this.assistant.guessAloud(transcript);
    if (answered) {
      this.tell(text);
      return;
    }
    const giveUp = () => this.tell(this.notUnderstood(said, text, missed));
    if (!this.meaning.ready || this.forField()) {
      giveUp();
      return;
    }
    const turn = this.turn;
    const commands = this.elsewhere(this.ofThisMode(phrases));
    void this.meaning
      .find(
        said,
        (id) =>
          !NEVER_BY_MEANING.includes(id) && (isPageCommand(id) || Object.hasOwn(commands, id)),
      )
      .then((ids) => {
        if (turn === this.turn && !this.askWhich(ids, phrases)) {
          giveUp();
        }
      });
  }

  /** A meaning is only a guess, so even a harmless command waits for the person's word. */
  private askWhich(ids: string[], phrases: Phrases): boolean {
    const page = this.pageVoice();
    if (!page || ids.length === 0) {
      return false;
    }
    page.offer(ids.map((id) => this.offerOf(id, phrases)));
    this.tell(
      ids.length === 1
        ? this.t('voice.didYouMean', { phrase: this.offerOf(ids[0], phrases).name })
        : this.t('voice.whichOne', { names: page.numbered() }),
    );
    return true;
  }

  private offerOf(id: string, phrases: Phrases): { name: string; take: () => string } {
    if (isPageCommand(id)) {
      const [name] = this.pageCommands()[id];
      return { name, take: () => this.pageVoice()?.handle(name) ?? '' };
    }
    const command = id as VoiceCommandId;
    const [name] = phrases[command];
    return {
      name,
      take: () => {
        this.run(command, normalizeTranscript(name), phrases);
        return '';
      },
    };
  }

  private pageCommands(): Record<PageCommand, string[]> {
    return this.i18n.translateObject('dictation.commands') as Record<PageCommand, string[]>;
  }

  /** Every way to say a command the language file has: the commands themselves and more wordings. */
  private examples(): Record<string, string[]> {
    const {
      go: _go,
      more: _more,
      ...commands
    } = this.i18n.translateObject('voice.commands') as Phrases;
    const { form, where } = this.pageCommands();
    const all: Record<string, string[]> = { ...commands, form, where };
    const others = this.i18n.translateObject('voice.examples') as Record<string, string[]>;
    for (const [id, phrases] of Object.entries(others)) {
      all[id] = [...(all[id] ?? []), ...phrases];
    }
    return Object.fromEntries(
      Object.entries(all).map(([id, phrases]) => [id, phrases.map(normalizeTranscript)]),
    );
  }

  /** The page is open already, so its button is meant rather than the page itself. */
  private suggestHere(said: string): boolean {
    const question = this.forField() ? null : this.pageVoice()?.suggestHere(said);
    if (question) this.tell(question);
    return !!question;
  }

  /** Asking "did you mean this page?" about the page that is open leads nowhere. */
  private elsewhere(phrases: Partial<Phrases>): Partial<Phrases> {
    return Object.fromEntries(
      Object.entries(phrases).filter(
        ([id]) => !isPage(id as VoiceCommandId) || !this.isOpen(PAGES[id as PageId].path),
      ),
    );
  }

  /** The phrase was heard not quite right: a harmless command is run at once, others need a yes. */
  private guess(said: string, commands: Partial<Phrases>, phrases: Phrases): boolean {
    const possible = this.elsewhere(this.ofThisMode(commands));
    // "Видалити конфігурацію" sounds like "створити конфігурацію", and must never make a new one.
    const { remove } = this.i18n.translateObject('things.voice') as Record<string, string[]>;
    if (remove.some((verb) => said.startsWith(`${verb} `))) {
      delete possible.configurationNew;
      delete possible.itemNew;
    }
    const found = closestCommand<VoiceCommandId>(said, possible);
    if (!found) {
      return false;
    }
    if (found.sure && !ASKED_ABOUT.includes(found.id)) {
      this.run(found.id, said, phrases);
      return true;
    }
    const page = this.pageVoice();
    if (!page) {
      return false;
    }
    const take = () => {
      this.run(found.id, normalizeTranscript(found.phrase), phrases);
      return '';
    };
    page.offer([{ name: found.phrase, take }]);
    this.tell(this.t('voice.didYouMean', { phrase: found.phrase }));
    return true;
  }

  /** The same words may name different pages in different modes: "моделі" of others and own ones. */
  private ofThisMode<T extends Partial<Phrases>>(phrases: T): Partial<Phrases> {
    return Object.fromEntries(
      Object.entries(phrases).filter(
        ([id]) => !isPage(id as VoiceCommandId) || canSee(this.auth, id as PageId),
      ),
    );
  }

  /** "Детальніше про створення власної моделі", or null when it is something else. */
  private details(said: string, phrases: Phrases): string | null {
    const start = [...phrases.more]
      .map(normalizeTranscript)
      .sort((a, b) => b.length - a.length)
      .find((phrase) => said.startsWith(`${phrase} `));
    return start ? this.assistant.moreAloud(said.slice(start.length).trim()) : null;
  }

  private run(command: VoiceCommandId, said: string, phrases: Phrases): void {
    if (isPage(command)) {
      this.goTo(command, said);
      return;
    }
    switch (command) {
      case 'repeat':
        this.repeat();
        break;
      case 'help':
        this.tell(this.help());
        break;
      case 'rules':
        this.tell(this.t(this.rules));
        break;
      case 'more':
      case 'hint':
        this.tell(this.assistant.hintAloud());
        break;
      case 'overview':
        this.tell(this.assistant.overview());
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
        if (!phrases.logout.includes(said)) {
          this.tell(this.t('voice.logoutAlone'));
          break;
        }
        void this.auth.logout();
        // Said once the home page is there: going to another page stops whatever is being said.
        void this.router
          .navigateByUrl('/')
          .then(() => this.tell(this.t('app.loggedOut'), { firm: true }));
        break;
      case 'stop':
        this.silence();
        break;
      case 'assistantOff':
        this.dismissed.next();
        break;
      case 'assistant':
        void this.assistant.open();
        break;
      case 'nextStep':
        void this.assistant.nextStepAloud().then((step) => this.tell(step));
        break;
      case 'news':
        this.openNews();
        break;
      case 'language':
        this.siteLanguage.change();
        break;
      case 'go':
        this.goToOffered();
        break;
    }
  }

  private repeat(): void {
    const question = this.pageVoice()?.repeatQuestion();
    if (question) {
      this.tell(question);
    } else if (this.narrator.ownReader()) {
      if (this.lastAnnouncement) void this.announcer.announce(this.lastAnnouncement);
    } else {
      this.narrator.repeat();
    }
  }

  private notUnderstood(said: string, similar: string, missed: number): string {
    this.missed = missed;
    // The browser writes the words of another language down with the letters of its own.
    const wrongLanguage = this.isForeign(said);
    if (
      !wrongLanguage &&
      !similar &&
      this.openPage.id() === 'home' &&
      !this.auth.isAuthenticated()
    ) {
      return this.t('voice.tryLogin');
    }
    if (!wrongLanguage && workingArea(this.document).querySelector(OWN_VOICE)) {
      return this.t('code.notHeard');
    }
    const more = wrongLanguage
      ? this.t('voice.listensIn')
      : similar || (missed > 1 ? this.t('voice.retry') : '');
    return `${this.t('voice.notUnderstood')} ${more}`.trim();
  }

  /** At least half of the words are commands of another language: "філ ін зе форм". */
  private isForeign(said: string): boolean {
    if (this.i18n.getActiveLang() === 'en' && /[а-яіїєґ]/i.test(said)) return true;
    const foreign = this.i18n.translateObject('voice.foreignWords') as string[];
    const words = said.split(' ');
    return words.filter((word) => foreign.includes(word)).length * 2 >= words.length;
  }

  private goToOffered(): void {
    const page = this.assistant.takePage();
    if (page) {
      this.open(page.path, page.title);
    } else {
      this.tell(this.t('assistant.nowhere'));
    }
  }

  private openNews(): void {
    const [first] = this.injector.get(News).all();
    if (first) {
      void this.router.navigateByUrl(first.path);
    } else {
      this.tell(this.t('news.none'));
    }
  }

  private goTo(asked: PageId, said = ''): void {
    // A guest goes on to the login page and from there to the page.
    const page = pageFor(this.auth, asked) ?? (this.auth.isAuthenticated() ? null : asked);
    if (page) {
      // "Під'єднати пристрій" names the page and, once the person is there, its button.
      const pressed = this.isOpen(PAGES[page].path) ? this.pageVoice()?.pressHere(said) : null;
      if (pressed) {
        this.tell(pressed);
      } else if (pressed !== '') {
        this.open(PAGES[page].path, this.t(`pages.${page}`), said);
      }
      return;
    }
    const { access } = PAGES[asked];
    if (access === 'guest' || access === 'signedIn' || access === 'anyone') {
      this.tell(this.t('voice.alreadyIn'));
      return;
    }
    const modes = modesOf(this.auth, asked).map((m) => this.t(`roles.${m}`));
    this.tell(
      modes.length > 0
        ? this.t('voice.notForYou', { page: this.t(`pages.${asked}`), modes: modes.join(', ') })
        : this.t('home.notYours'),
    );
  }

  /** "Написати звернення" where a new request is being written already: nobody wants to leave it. */
  private openPart(said: string): string | null {
    const titles = this.document.querySelectorAll('#main-content app-parts.open h2');
    const title = [...titles].find(isShown)?.textContent ?? '';
    const words = new Set(normalizeTranscript(title).split(' '));
    const own = normalizeTranscript(
      this.document.querySelector('#main-content h1')?.textContent ?? '',
    );
    return said.split(' ').some((w) => w.length > 3 && words.has(w) && !own.includes(w))
      ? title.trim()
      : null;
  }

  private isOpen(path: string): boolean {
    return pathOf(this.router.url) === path;
  }

  private open(path: string, title: string, said = ''): void {
    if (this.isOpen(path)) {
      // Inside one of its parts the page itself is the list of them.
      const way = this.back.way();
      const part = this.openPart(said);
      if (part) {
        this.tell(this.t('voice.alreadyHere', { page: part }));
        return;
      }
      if (way?.title === null && way.part === null) {
        this.back.go();
        return;
      }
      // "Скасувати підписку" names more than the page, and there may be an answer to that.
      const { answered, text } = this.assistant.guessAloud(said);
      this.tell(answered ? text : this.t('voice.alreadyHere', { page: title }));
      return;
    }
    void this.router.navigateByUrl(path).then((opened) => {
      if (opened) this.feedback('accepted');
    });
    // While the site is read aloud, the new page names itself.
    if (!this.narrator.on()) {
      this.tell(this.t('voice.opening', { page: title }));
    }
  }

  private help(): string {
    return [
      this.t(this.rules),
      this.t('voice.helpMore'),
      ...(this.openPage.id() === 'settings' ? [this.t('voice.helpSettings')] : []),
      this.assistant.options(),
    ]
      .filter(Boolean)
      .join(' ');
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
      this.speak(text, true);
    } else {
      this.tell(text);
    }
  }

  /**
   * The text of a list is every option in it: twelve joystick lists would be read as 144 gestures.
   * So a copy of the page is read where each list has only its chosen option. The copy has to be
   * on the page for a moment: `innerText` needs the layout.
   */
  private textOf(main: HTMLElement): string {
    const lists = main.querySelectorAll('select');
    if (lists.length === 0 && !main.querySelector('[data-unsaid]')) {
      return main.innerText ?? main.textContent ?? '';
    }
    const copy = main.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('img, [data-unsaid]').forEach((el) => el.remove());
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

  /** Says it in both ways: aloud and, for a screen reader, in the live region. */
  tell(text: string, { firm = false, aside = false } = {}): Promise<void> {
    if (!aside) this.lastAnnouncement = text;
    this.narrator.willBeAnnounced(text);
    void this.announcer.announce(text);
    return this.speak(text, false, firm, aside);
  }

  /** A screen reader reads the announcement, so the site itself keeps silent next to it. */
  private speak(text: string, byItem = false, firm = false, aside = false): Promise<void> {
    if (this.narrator.ownReader()) {
      return Promise.resolve();
    }
    const phrase = ++this.phrase;
    this.isReading.set(this.output.supported && text.length > LONG_TEXT);
    const reading =
      byItem && text.length > LONG_TEXT
        ? this.narrator.sayParts(text.split(/(?<=[.!?…])\s+(?=[^\p{Ll}])/u))
        : this.narrator.say(text, { firm, aside });
    return reading.then(() => {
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

function pathOf(url: string): string {
  return url.split(/[?#]/)[0];
}

function wholeCommand(phrases: Partial<Phrases>, said: string): VoiceCommandId | null {
  const found = (Object.entries(phrases) as [VoiceCommandId, string[]][]).find(([, list]) =>
    list.some((phrase) => normalizeTranscript(phrase) === said),
  );
  return found?.[0] ?? null;
}
