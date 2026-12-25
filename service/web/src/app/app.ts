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
import { RouterLink, RouterOutlet } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatToolbarModule } from '@angular/material/toolbar';
import { TranslocoPipe } from '@jsverse/transloco';
import { Assistant } from './core/assistant/assistant';
import { AssistantSwitch } from './core/assistant/assistant-switch';
import { AuthService } from './core/auth/auth.service';
import { SiteLanguage } from './core/i18n/site-language';
import { Narrator } from './core/narrator/narrator';
import { NavigationFocus } from './core/narrator/navigation-focus';
import { News } from './core/news/news.service';
import { OpenPage, PAGES, PageId, choicesOf, parentOf, sectionOf } from './core/site-map/site-map';
import { VoiceControlService } from './core/voice/voice-control.service';

@Component({
  selector: 'app-root',
  imports: [
    RouterOutlet,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatToolbarModule,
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
    '(document:keydown.space)': 'goOn($event)',
    '(document:keydown.escape)': 'silence()',
  },
})
export class App {
  protected readonly auth = inject(AuthService);
  private readonly answers = inject(Assistant);
  protected readonly assistant = inject(AssistantSwitch);
  protected readonly language = inject(SiteLanguage);
  protected readonly news = inject(News);
  protected readonly voice = inject(VoiceControlService);
  protected readonly narrator = inject(Narrator);
  protected readonly page = inject(OpenPage);
  private readonly document = inject(DOCUMENT);
  /** The very first screen: nothing but the choice between going on with the assistant and without it. */
  protected readonly welcoming = computed(() => this.assistant.asking() === 'welcome');
  private readonly assistantButton = viewChild.required<string, ElementRef<HTMLElement>>(
    'assistantButton',
    { read: ElementRef },
  );

  protected readonly menu = computed(() =>
    (choicesOf(this.auth, 'home') as readonly PageId[]).map((id) => ({ id, path: PAGES[id].path })),
  );
  private readonly section = computed(() => sectionOf(this.auth, this.page.id()));
  /** One level up; pages of the menu have the menu itself. */
  protected readonly parent = computed(() => {
    const id = parentOf(this.auth, this.page.id());
    return id && { id, path: PAGES[id].path };
  });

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
    });
    const focus = inject(NavigationFocus);
    let wasWelcoming = false;
    effect(() => {
      const welcoming = this.welcoming();
      if (wasWelcoming && !welcoming) {
        // The next Tab, or the next line of a screen reader, is the page itself and not its menu.
        focus.toHeading();
      } else if (!welcoming && !this.assistant.asking() && this.isIn('.assistant-panel')) {
        // The browser may answer for the person while the focus is still in the question.
        afterNextRender(() => this.assistantButton().nativeElement.focus(), { injector });
      }
      wasWelcoming = welcoming;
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

  /** Enter or Space anywhere on the first screen, unless a button is pressed with it. */
  protected goOn(event: Event): void {
    // A key still held from the page before is not an answer.
    if (this.welcoming() && !this.isIn('button') && !(event as KeyboardEvent).repeat) {
      event.preventDefault();
      this.assistant.readWith(false);
    }
  }

  /**
   * Who pressed the button by ear is told how to bring the voice back. A mouse means that the person
   * sees the screen or that a screen reader pressed for them, and neither needs that.
   */
  protected goWithout(event: Event): void {
    this.assistant.refuse((event as PointerEvent).pointerType !== 'mouse');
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
