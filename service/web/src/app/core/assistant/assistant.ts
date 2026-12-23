import { Injectable, Injector, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { AuthService } from '../auth/auth.service';
import { NextStep } from '../next-step/next-step';
import {
  Choice,
  OpenPage,
  PAGES,
  PageId,
  canSee,
  choicesOf,
  modesOf,
  titleOf,
} from '../site-map/site-map';
import { normalizeTranscript } from '../voice/voice-command-matcher';
import { PAGE_QUESTIONS, QUESTION_PAGES } from './questions';
import { Match, PreparedQuestion, QuestionMatcher } from './question-matcher';

export interface PageLink {
  title: string;
  path: string;
}

export interface Answer {
  answer: string;
  /** Where to do it, or null when there is nowhere to go or the person cannot open it now. */
  page: PageLink | null;
}

export interface Question extends Answer {
  id: string;
  title: string;
  /** It is done in another mode of the site, and the page is where to change the mode. */
  elsewhere: boolean;
}

type Named = Pick<PreparedQuestion, 'title' | 'ask'>;

/** More questions than this are not remembered by ear. */
const MOST_ALOUD = 2;

/**
 * Helps on the site: a hint about the open page, the next step, and answers to prepared questions.
 * All the answers are in the language file; a question is never sent anywhere.
 */
@Injectable({ providedIn: 'root' })
export class Assistant {
  private readonly i18n = inject(TranslocoService);
  private readonly openPage = inject(OpenPage);
  private readonly auth = inject(AuthService);
  private readonly steps = inject(NextStep);
  private readonly injector = inject(Injector);

  private matcher: { lang: string; value: QuestionMatcher } | null = null;
  /** The page of the last spoken answer, for the command "перейти". */
  private offered: PageLink | null = null;
  /** Pages the person has heard about since the site was opened: next time only their choices are told. */
  private readonly known = new Set<string>();
  /** The tip was told to a guest or to a signed-in person. */
  private readonly tipped = new Set<string>();

  /** Opens the panel; it is loaded only for those who need it. */
  async open(): Promise<void> {
    const { AssistantPanel } = await import('./assistant-panel');
    this.injector.get(AssistantPanel).open();
  }

  find(text: string): Match {
    return this.matcherNow().find(text);
  }

  question(id: string): Question {
    const { title, answer } = this.prepared()[id];
    const pages = QUESTION_PAGES[id];
    const open = pages.find((page) => canSee(this.auth, page));
    const modes = open ? '' : this.otherModes(pages);
    if (modes) {
      return {
        id,
        title,
        answer: `${answer} ${this.t('inOtherMode', { modes })}`,
        page: this.link('mode'),
        elsewhere: true,
      };
    }
    return { id, title, answer, page: open ? this.link(open) : null, elsewhere: false };
  }

  hint(): string {
    return this.t(`hints.${this.openPage.id()}`);
  }

  pageQuestions(): Question[] {
    return (PAGE_QUESTIONS[this.openPage.id()] ?? []).map((id) => this.question(id));
  }

  async nextStep(): Promise<Answer> {
    const { step, name, count, page, path } = await this.steps.find();
    return {
      answer: this.t(`next.${step}`, { name, count }),
      page: page && path ? { title: this.i18n.translate(`pages.${page}`), path } : null,
    };
  }

  /** The answer to a spoken question, or null: then the phrase is a command or not for us. */
  answerAloud(transcript: string): string | null {
    const matcher = this.matcherNow();
    const id = matcher.isQuestion(transcript) ? matcher.find(transcript).answer : null;
    return id === null ? null : this.aloud(this.question(id));
  }

  /** For a phrase nobody else has understood: the answer, or close questions, or an empty text. */
  guessAloud(transcript: string): { answered: boolean; text: string } {
    const { answer, similar } = this.find(transcript);
    if (answer !== null) {
      return { answered: true, text: this.aloud(this.question(answer)) };
    }
    const questions = this.titles(similar.map((id) => this.question(id)));
    return { answered: false, text: questions && this.t('similarVoice', { questions }) };
  }

  hintAloud(): string {
    const questions = this.titles(this.pageQuestions());
    return questions ? `${this.hint()} ${this.t('canAsk', { questions })}` : this.hint();
  }

  /** What a person hears on every page: its name, what it is for and where to go from it. */
  overview(): string {
    const page = this.openPage.id();
    const viewer = this.auth.isAuthenticated() ? 'signedIn' : 'guest';
    const isNew = !this.known.has(`${viewer} ${page}`);
    this.known.add(`${viewer} ${page}`);
    const options = this.options();
    const tip = options !== '' && !this.tipped.has(viewer);
    if (tip) {
      this.tipped.add(viewer);
    }
    return [
      `${this.i18n.translate(`pages.${page}`)}.`,
      isNew ? this.hint() : '',
      options,
      tip ? this.t(`tip.${viewer}`) : '',
    ]
      .filter(Boolean)
      .join(' ');
  }

  /** "Можна вибрати: …", or an empty text on a page that does not lead further. */
  options(): string {
    const choices = this.names(choicesOf(this.auth, this.openPage.id()));
    return choices && this.t('choices', { choices });
  }

  /** The answer to "детальніше про …": about a page the person can open, or about anything prepared. */
  moreAloud(said: string): string {
    const pages = this.pagesToTell();
    const id = nameSaid(pages, said) ?? this.closest(pages, said);
    if (id !== null) {
      return Object.hasOwn(pages, id) ? this.about(id as Choice) : this.aloud(this.question(id));
    }
    // Everything can be asked from the menu, so the list is never empty.
    return (
      this.guessAloud(said).text ||
      this.t('noDetails', { said, choices: this.names(this.toKnow()) })
    );
  }

  async nextStepAloud(): Promise<string> {
    return this.aloud(await this.nextStep());
  }

  /** The page the last spoken answer offered; only once. */
  takePage(): PageLink | null {
    const page = this.offered;
    this.offered = null;
    return page;
  }

  private aloud({ answer, page }: Answer): string {
    this.offered = page;
    return page ? `${answer} ${this.t('sayGo', { page: page.title })}` : answer;
  }

  private titles(questions: Question[]): string {
    return questions
      .slice(0, MOST_ALOUD)
      .map((q) => q.title)
      .join(' ');
  }

  /** Names of the modes where this person can find one of these pages. */
  private otherModes(pages: readonly PageId[]): string {
    if (!this.auth.isAuthenticated()) {
      return '';
    }
    const modes = new Set(pages.flatMap((page) => modesOf(this.auth, page)));
    return [...modes].map((mode) => this.i18n.translate(`roles.${mode}`)).join(', ');
  }

  private link(page: PageId): PageLink {
    return { title: this.i18n.translate(`pages.${page}`), path: PAGES[page].path };
  }

  private names(choices: readonly Choice[]): string {
    return choices.map((c) => this.i18n.translate(titleOf(c))).join(', ');
  }

  /** What can be chosen here, and on a page that leads nowhere what the menu offers. */
  private toKnow(): readonly Choice[] {
    const here = choicesOf(this.auth, this.openPage.id());
    return here.length > 0 ? here : choicesOf(this.auth, 'home');
  }

  /** The pages this person can open and the words they are called by. */
  private pagesToTell(): Record<string, Named> {
    const phrases = this.i18n.translateObject('voice.commands') as Record<string, string[]>;
    const about = this.i18n.translateObject('choices') as Record<string, string>;
    const pages = (Object.keys(about) as Choice[]).filter((id) =>
      id === 'logout' ? this.auth.isAuthenticated() : canSee(this.auth, id),
    );
    // What is on the screen now goes first: "моделі" is one thing here and another there.
    const ordered = [...new Set([...this.toKnow(), ...pages])];
    return Object.fromEntries(
      ordered.map((id) => [
        id,
        { title: this.i18n.translate<string>(titleOf(id)), ask: phrases[id] ?? [] },
      ]),
    );
  }

  /** A page or a prepared question, whichever is closer. */
  private closest(pages: Record<string, Named>, said: string): string | null {
    const questions = Object.fromEntries(
      Object.entries(this.prepared()).filter(([id]) => !Object.hasOwn(pages, id)),
    );
    return this.newMatcher({ ...pages, ...questions }).find(said).answer;
  }

  private about(page: Choice): string {
    const title = this.i18n.translate(titleOf(page));
    const text = `${title}. ${this.i18n.translate(`choices.${page}`)}`;
    return this.aloud({ answer: text, page: page === 'logout' ? null : this.link(page) });
  }

  private matcherNow(): QuestionMatcher {
    const lang = this.i18n.getActiveLang();
    if (this.matcher?.lang !== lang) {
      this.matcher = { lang, value: this.newMatcher(this.prepared()) };
    }
    return this.matcher.value;
  }

  private newMatcher(named: Record<string, Named>): QuestionMatcher {
    return new QuestionMatcher(
      named,
      this.i18n.translateObject('assistant.fillerWords') as string[],
      this.i18n.translateObject('assistant.questionWords') as string[],
    );
  }

  private prepared(): Record<string, PreparedQuestion> {
    return this.i18n.translateObject('assistant.questions') as Record<string, PreparedQuestion>;
  }

  private t(key: string, params?: Record<string, unknown>): string {
    return this.i18n.translate(`assistant.${key}`, params);
  }
}

function nameSaid(pages: Record<string, Named>, said: string): string | null {
  const name = normalizeTranscript(said);
  const found = Object.entries(pages).find(([, { title, ask }]) =>
    [title, ...ask].some((phrase) => normalizeTranscript(phrase) === name),
  );
  return found?.[0] ?? null;
}
