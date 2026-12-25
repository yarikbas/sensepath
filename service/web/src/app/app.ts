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
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink, RouterOutlet } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { Assistant } from './core/assistant/assistant';
import { AssistantSwitch } from './core/assistant/assistant-switch';
import { AuthService } from './core/auth/auth.service';
import { SiteLanguage } from './core/i18n/site-language';
import { Narrator } from './core/narrator/narrator';
import { News } from './core/news/news.service';
import { Back } from './core/screens/back';
import { OpenPage, PAGES, PageId, choicesOf, sectionOf } from './core/site-map/site-map';
import { VoiceControlService } from './core/voice/voice-control.service';

@Component({
  selector: 'app-root',
  imports: [
    NgTemplateOutlet,
    RouterOutlet,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    TranslocoPipe,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  host: {
    // The key itself, not its letter: on the Ukrainian layout the same key types "м".
    '(document:keydown.code.alt.keyv)': 'toggleAssistant($event)',
    '(document:keydown.code.alt.keyg)': 'dictate($event)',
    '(document:keydown.code.alt.keyq)': 'openAnswers($event)',
    '(document:keydown.code.alt.keyo)': 'toggleNarration($event)',
    '(document:keydown.enter)': 'goOn($event)',
    '(document:keydown.escape)': 'escape($event)',
    '(document:keydown.control)': 'hush()',
  },
})
export class App {
  protected readonly auth = inject(AuthService);
  protected readonly answers = inject(Assistant);
  private readonly back = inject(Back);
  protected readonly assistant = inject(AssistantSwitch);
  protected readonly language = inject(SiteLanguage);
  protected readonly news = inject(News);
  protected readonly voice = inject(VoiceControlService);
  protected readonly narrator = inject(Narrator);
  protected readonly page = inject(OpenPage);
  private readonly document = inject(DOCUMENT);
  /** The very first screen: nothing but the choice between going on with the assistant and without it. */
  protected readonly welcoming = computed(() => this.assistant.asking() === 'welcome');
  private readonly welcome = viewChild<string, ElementRef<HTMLElement>>('welcome', {
    read: ElementRef,
  });
  private readonly assistantButton = viewChild.required<string, ElementRef<HTMLElement>>(
    'assistantButton',
    { read: ElementRef },
  );

  /** Those who only use a device, and guests: one thing at a time, all the ways are on the home page. */
  protected readonly simple = computed(
    () => !this.auth.isAuthenticated() || this.auth.mode() === 'user',
  );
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
    // Loaded only for those who need it; from then on it follows the narrator and the page itself.
    const injector = inject(Injector);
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
    effect(() => {
      if (this.welcoming()) {
        afterNextRender(() => this.welcome()?.nativeElement.focus(), { injector });
      } else if (!this.assistant.asking() && this.isIn('.assistant-panel')) {
        // The browser may answer for the person while the focus is still in the question.
        afterNextRender(() => this.assistantButton().nativeElement.focus(), { injector });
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

  /** Dictates into the field where the cursor is. */
  protected dictate(event: Event): void {
    event.preventDefault();
    const field = this.document.activeElement;
    if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
      void this.voice.dictate(field);
    }
  }

  protected openAnswers(event: Event): void {
    event.preventDefault();
    void this.answers.open();
  }

  protected toggleAssistant(event: Event): void {
    event.preventDefault();
    this.assistant.toggle();
  }

  protected toggleNarration(event: Event): void {
    event.preventDefault();
    if (this.narrator.on()) {
      this.narrator.turnOff();
    } else {
      void this.narrator.turnOn();
    }
  }

  /** Enter anywhere on the first screen, unless a button is pressed with it. */
  protected goOn(event: Event): void {
    if (this.welcoming() && !this.isIn('button')) {
      event.preventDefault();
      this.assistant.readWith(false);
    }
  }

  /** Where the site reads itself, Escape is "back" (PageKeys); an open question comes first. */
  protected escape(event: Event): void {
    if (this.voice.notice() || this.assistant.asking()) {
      event.preventDefault();
      this.silence();
    } else if (this.narrator.mode() !== 'all') {
      this.silence();
    }
  }

  /** Control is the key that stops a screen reader. */
  protected hush(): void {
    if (this.narrator.mode() === 'all') {
      this.assistant.hush();
    }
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
  private leave(panel: string): void {
    if (this.isIn(panel)) {
      this.assistantButton().nativeElement.focus();
    }
  }

  private isIn(selector: string): boolean {
    return !!this.document.activeElement?.closest(selector);
  }
}
