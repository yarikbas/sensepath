import { Component, DOCUMENT, ElementRef, inject, viewChild } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatToolbarModule } from '@angular/material/toolbar';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from './core/auth/auth.service';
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
    '(document:keydown.escape)': 'silence()',
  },
})
export class App {
  protected readonly auth = inject(AuthService);
  protected readonly news = inject(News);
  protected readonly voice = inject(VoiceControlService);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly voiceButton = viewChild.required<string, ElementRef<HTMLElement>>(
    'voiceButton',
    {
      read: ElementRef,
    },
  );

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
