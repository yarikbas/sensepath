import {
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  Injector,
  effect,
  inject,
  viewChild,
} from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatToolbarModule } from '@angular/material/toolbar';
import { TranslocoPipe } from '@jsverse/transloco';
import { Assistant } from './core/assistant/assistant';
import { AuthService } from './core/auth/auth.service';
import { Narrator } from './core/narrator/narrator';
import { News } from './core/news/news.service';
import { VoiceControlService } from './core/voice/voice-control.service';

@Component({
  selector: 'app-root',
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatButtonModule,
    MatIconModule,
    MatToolbarModule,
    TranslocoPipe,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  host: {
    // The key itself, not its letter: on the Ukrainian layout the same key types "м".
    '(document:keydown.code.alt.keyv)': 'toggleVoice($event)',
    '(document:keydown.code.alt.keyg)': 'dictate($event)',
    '(document:keydown.code.alt.keyq)': 'openAssistant($event)',
    '(document:keydown.code.alt.keyo)': 'toggleNarration($event)',
    '(document:keydown.tab)': 'narrator.invite()',
    '(document:keydown.escape)': 'escape()',
  },
})
export class App {
  protected readonly auth = inject(AuthService);
  private readonly assistant = inject(Assistant);
  protected readonly news = inject(News);
  protected readonly voice = inject(VoiceControlService);
  protected readonly narrator = inject(Narrator);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly voiceButton = viewChild.required<string, ElementRef<HTMLElement>>(
    'voiceButton',
    {
      read: ElementRef,
    },
  );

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
  }

  /** Dictates into the field where the cursor is. */
  protected dictate(event: Event): void {
    event.preventDefault();
    const field = this.document.activeElement;
    if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
      void this.voice.dictate(field);
    }
  }

  protected openAssistant(event?: Event): void {
    event?.preventDefault();
    void this.assistant.open();
  }

  protected toggleNarration(event?: Event): void {
    event?.preventDefault();
    this.keepFocus(() => {
      if (this.narrator.on()) {
        this.narrator.turnOff();
      } else {
        void this.narrator.turnOn();
      }
    });
  }

  protected useOwnReader(): void {
    this.keepFocus(() => this.narrator.useOwnReader());
  }

  protected refuseNarration(): void {
    this.keepFocus(() => this.narrator.turnOff());
  }

  /** Stops the voice; Escape is also the answer "no" to the offer to read the site aloud. */
  protected escape(): void {
    if (this.narrator.inviting()) {
      this.refuseNarration();
    }
    this.silence();
  }

  protected toggleVoice(event?: Event): void {
    event?.preventDefault();
    this.voice.toggle();
  }

  protected silence(): void {
    this.keepFocus(() => this.voice.silence());
  }

  protected agree(): void {
    this.keepFocus(() => this.voice.toggle());
  }

  /** A panel disappears together with the button that was pressed in it: the focus goes to the voice button. */
  private keepFocus(action: () => void): void {
    const inPanel = this.document.activeElement?.closest('.voice-panel');
    action();
    if (inPanel) {
      this.voiceButton().nativeElement.focus();
    }
  }

  protected async logout(): Promise<void> {
    await this.auth.logout();
    await this.router.navigateByUrl('/');
  }
}
