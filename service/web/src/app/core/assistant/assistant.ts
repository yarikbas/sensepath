import { Injectable, Injector, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { offeredModes } from '../auth/access';
import { AuthService } from '../auth/auth.service';
import { NextStep } from '../next-step/next-step';
import { PAGES, PAGE_QUESTIONS, PageId, PlaceOnSite, QUESTION_PAGES } from './questions';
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

/** More questions than this are not remembered by ear. */
const MOST_ALOUD = 2;

/**
 * Helps on the site: a hint about the open page, the next step, and answers to prepared questions.
 * All the answers are in the language file; a question is never sent anywhere.
 */
@Injectable({ providedIn: 'root' })
export class Assistant {
  private readonly i18n = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly steps = inject(NextStep);
  private readonly injector = inject(Injector);

  private matcher: { lang: string; value: QuestionMatcher } | null = null;
  /** The page of the last spoken answer, for the command "перейти". */
  private offered: PageLink | null = null;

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
    const open = pages.find((page) => this.canOpen(page));
    if (open) {
      return { id, title, answer, page: this.link(open), elsewhere: false };
    }
    const modes = this.otherModes(pages);
    return modes
      ? {
          id,
          title,
          answer: `${answer} ${this.t('inOtherMode', { modes })}`,
          page: this.link('mode'),
          elsewhere: true,
        }
      : { id, title, answer, page: null, elsewhere: false };
  }

  hint(): string {
    return this.t(`hints.${this.pageId()}`);
  }

  pageQuestions(): Question[] {
    return (PAGE_QUESTIONS[this.pageId()] ?? []).map((id) => this.question(id));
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

  private canOpen(page: PageId): boolean {
    const { modes }: PlaceOnSite = PAGES[page];
    if (!this.auth.isAuthenticated() || modes === 'guest') {
      return modes === 'guest' && !this.auth.isAuthenticated();
    }
    return modes === 'all' || this.auth.hasAnyRole(modes);
  }

  /** Names of the modes this person can switch to and find one of these pages there. */
  private otherModes(pages: readonly PageId[]): string {
    if (!this.auth.isAuthenticated()) {
      return '';
    }
    const places: PlaceOnSite[] = pages.map((page) => PAGES[page]);
    return offeredModes(this.auth)
      .filter((mode) => places.some(({ modes }) => Array.isArray(modes) && modes.includes(mode)))
      .map((mode) => this.i18n.translate(`roles.${mode}`))
      .join(', ');
  }

  private link(page: PageId): PageLink {
    return { title: this.i18n.translate(`pages.${page}`), path: PAGES[page].path };
  }

  /** Every route has its title key, e.g. `pages.devices`. */
  private pageId(): string {
    let route = this.router.routerState.snapshot.root;
    while (route.firstChild) {
      route = route.firstChild;
    }
    return (route.title ?? 'pages.home').replace('pages.', '');
  }

  private matcherNow(): QuestionMatcher {
    const lang = this.i18n.getActiveLang();
    if (this.matcher?.lang !== lang) {
      const value = new QuestionMatcher(
        this.prepared(),
        this.i18n.translateObject('assistant.fillerWords') as string[],
        this.i18n.translateObject('assistant.questionWords') as string[],
      );
      this.matcher = { lang, value };
    }
    return this.matcher.value;
  }

  private prepared(): Record<string, PreparedQuestion> {
    return this.i18n.translateObject('assistant.questions') as Record<string, PreparedQuestion>;
  }

  private t(key: string, params?: Record<string, unknown>): string {
    return this.i18n.translate(`assistant.${key}`, params);
  }
}
