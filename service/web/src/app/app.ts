import {
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  untracked,
  viewChild,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { AssistantSwitch } from './core/assistant/assistant-switch';
import { SpaceBar } from './core/assistant/space-bar';
import { AuthService } from './core/auth/auth.service';
import { Narrator } from './core/narrator/narrator';
import { NewsBar } from './core/news/news-bar';
import { News } from './core/news/news.service';
import { Back } from './core/screens/back';
import { GuideFocus } from './core/screens/guide-focus';
import { ClosedNote } from './core/auth/closed-note';
import { OpenPage, PAGES, PageId, START, choicesOf, sectionOf } from './core/site-map/site-map';
import { VoiceControlService } from './core/voice/voice-control.service';
import { LostPage } from './core/ui/lost-page';
import { safeReturnUrl } from './pages/form-utils';

@Component({
  selector: 'app-root',
  imports: [
    ClosedNote,
    NewsBar,
    NgTemplateOutlet,
    RouterOutlet,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    TranslocoPipe,
  ],
  templateUrl: './app.html',
  styleUrls: ['./app.scss', './app-header.scss'],
  host: {
    '(document:keydown)': 'answerWelcome($event)',
    '(document:keydown.escape)': 'goBack($event)',
    '(document:keydown.control)': 'hush()',
  },
})
export class App {
  protected readonly auth = inject(AuthService);
  private readonly back = inject(Back);
  protected readonly assistant = inject(AssistantSwitch);
  protected readonly news = inject(News);
  protected readonly voice = inject(VoiceControlService);
  protected readonly narrator = inject(Narrator);
  protected readonly page = inject(OpenPage);
  protected readonly lost = inject(LostPage);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly retrying = signal(false);
  /** The server was asked again and still did not answer. */
  protected readonly stillDown = signal(false);
  /** The very first screen: nothing but the choice between going on with the assistant and without it. */
  protected readonly welcoming = computed(() => this.assistant.asking() === 'welcome');
  private readonly guideFocus = inject(GuideFocus);
  private readonly welcome = viewChild<string, ElementRef<HTMLElement>>('welcome', {
    read: ElementRef,
  });
  private readonly assistantButton = viewChild<string, ElementRef<HTMLElement>>('assistantButton', {
    read: ElementRef,
  });

  /** Those who only use a device, and guests: one thing at a time, all the ways are on the home page. */
  protected readonly simple = computed(
    () => !this.auth.isAuthenticated() || this.auth.mode() === 'user',
  );
  /** Some start right at their work. */
  protected readonly hasHome = computed(() => !START[this.auth.mode()!]);
  protected readonly menu = computed(() =>
    this.simple()
      ? []
      : (choicesOf(this.auth, 'home') as readonly PageId[]).map((id) => ({
          id,
          path: PAGES[id].path,
        })),
  );
  /** Before the person has signed in there is nowhere to go home to, and on the home page they are there. */
  protected readonly firstSteps = computed(
    () => !this.auth.isAuthenticated() || this.page.id() === 'home',
  );
  /** The menu of a workspace leads home already. */
  protected readonly way = computed(() => {
    const way = this.back.way();
    return this.simple() || way?.title !== 'pages.home' ? way : null;
  });
  private readonly section = computed(() => sectionOf(this.auth, this.page.id()));

  constructor() {
    inject(SpaceBar);
    // Loaded only for those who need it; from then on it follows the narrator and the page itself.
    const injector = this.injector;
    const destroyRef = inject(DestroyRef);
    effect(() => {
      if (this.narrator.mode() !== 'off') {
        void import('./core/narrator/page-narrator').then(
          (m) => destroyRef.destroyed || injector.get(m.PageNarrator),
        );
      }
      if (this.narrator.mode() === 'all') {
        void import('./core/screens/page-keys').then(
          (m) => destroyRef.destroyed || injector.get(m.PageKeys),
        );
      }
    });
    // Dialogs are outside of this component and look the same.
    effect(() => {
      const { classList } = this.document.body;
      classList.toggle('simple', this.simple());
      classList.toggle('workspace', !this.simple());
    });
    // On a phone the menu is wider than the screen: the open page has to be seen in it.
    effect(() => {
      this.page.id();
      afterNextRender(() => this.showInMenu(), { injector });
    });
    let wasWelcoming = false;
    effect(() => {
      if (this.welcoming()) {
        wasWelcoming = true;
        afterNextRender(() => this.welcome()?.nativeElement.focus(), { injector });
      } else if (wasWelcoming) {
        wasWelcoming = false;
        // Whoever listens to the site is led by the assistant itself.
        if (!untracked(this.narrator.on)) {
          afterNextRender(() => this.focusTitle(), { injector });
        }
      } else if (!this.assistant.asking() && this.isIn('.assistant-panel')) {
        // The browser may answer for the person while the focus is still in the question.
        afterNextRender(() => this.assistantButton()?.nativeElement.focus(), { injector });
      }
    });
  }

  /** "true" for the part of the site the open page belongs to. */
  protected currentIn(section: PageId): 'page' | 'true' | null {
    return this.page.id() === section ? 'page' : this.section() === section ? 'true' : null;
  }

  /** What waits for the person in this part of the site. */
  protected waiting(section: PageId): { key: string; count: number } | null {
    const waiting =
      section === 'datasets'
        ? { key: 'nav.returnedCount', count: this.news.returned().length }
        : section === 'support'
          ? { key: 'nav.answersCount', count: this.news.answers().length }
          : null;
    return waiting?.count ? waiting : null;
  }

  /** The first screen: 1 or Enter goes on with the assistant, 2 without it. */
  protected answerWelcome(event: KeyboardEvent): void {
    const { key, repeat, ctrlKey, altKey, metaKey } = event;
    if (!this.welcoming() || repeat || ctrlKey || altKey || metaKey) {
      return;
    }
    if (key === '1' || (key === 'Enter' && !this.isIn('button'))) {
      event.preventDefault();
      this.assistant.accept();
    } else if (key === '2') {
      event.preventDefault();
      this.assistant.refuse();
    }
  }

  /** Asks the server again who is here; on the sign-in page the person then goes on to where they were going. */
  protected async restore(): Promise<void> {
    if (this.retrying()) {
      return;
    }
    const wasThere = this.isIn('.unreachable');
    this.retrying.set(true);
    this.stillDown.set(false);
    try {
      await this.auth.restoreSession();
    } finally {
      this.retrying.set(false);
    }
    if (this.auth.unreachable()) {
      this.stillDown.set(true);
      return;
    }
    if (this.auth.isAuthenticated() && /^\/(login|confirm)\b/.test(this.router.url)) {
      const { queryParams } = this.router.parseUrl(this.router.url);
      await this.router.navigateByUrl(safeReturnUrl(queryParams['returnUrl'] ?? null));
    }
    // The pressed button is gone with the panel: the focus goes to the page.
    if (wasThere) {
      afterNextRender(() => this.focusTitle(), { injector: this.injector });
    }
  }

  /** Control is the key that stops a screen reader. */
  protected hush(): void {
    this.assistant.hush();
  }

  protected goBack(event: Event): void {
    if (
      event.defaultPrevented ||
      (event instanceof KeyboardEvent && event.repeat) ||
      document.querySelector(
        'dialog[open], [role="dialog"], [role="alertdialog"], .cdk-overlay-pane:not(:empty)',
      )
    )
      return;
    event.preventDefault();
    this.narrator.stop();
    this.back.go();
  }

  protected silence(): void {
    this.leave('.voice-notice');
    this.assistant.hush();
  }

  protected agree(): void {
    this.leave('.voice-notice');
    this.voice.agree();
  }

  /** A panel disappears together with the button that was pressed in it: the focus goes to the assistant. */
  private showInMenu(): void {
    const menu = this.element.querySelector('header nav');
    const open = menu?.querySelector<HTMLElement>('[aria-current]');
    if (menu && open) {
      menu.scrollLeft = open.offsetLeft - (menu.clientWidth - open.offsetWidth) / 2;
    }
  }

  private leave(panel: string): void {
    if (this.isIn(panel)) {
      this.assistantButton()?.nativeElement.focus();
    }
  }

  /** What the page is about, for those who use their own screen reader or none. */
  private focusTitle(): void {
    if (this.guideFocus.offer()) return;
    const title = this.document.querySelector<HTMLElement>('main h1');
    title?.setAttribute('tabindex', '-1');
    title?.focus();
  }

  private isIn(selector: string): boolean {
    return !!this.document.activeElement?.closest(selector);
  }
}
