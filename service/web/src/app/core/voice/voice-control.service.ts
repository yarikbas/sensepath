import { DOCUMENT, Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TranslocoService } from '@jsverse/transloco';
import { Subscription } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { SPEECH_INPUT, SPEECH_OUTPUT, speechLang } from './speech';
import { VoiceCommandMatcher } from './voice-command-matcher';

export type VoiceCommandId =
  | 'home'
  | 'profile'
  | 'datasets'
  | 'training'
  | 'models'
  | 'login'
  | 'register'
  | 'help'
  | 'readPage'
  | 'logout'
  | 'stop';

const PAGES: Partial<Record<VoiceCommandId, string>> = {
  home: '/',
  profile: '/profile',
  datasets: '/datasets',
  training: '/training',
  models: '/models',
  login: '/login',
  register: '/register',
};

/**
 * Site-wide voice control: listens through the SpeechInput port, matches phrases from the
 * current language file and answers both through the screen reader (aria-live) and SpeechOutput.
 */
@Injectable({ providedIn: 'root' })
export class VoiceControlService {
  private readonly input = inject(SPEECH_INPUT);
  private readonly output = inject(SPEECH_OUTPUT);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(TranslocoService);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly document = inject(DOCUMENT);

  private readonly isActive = signal(false);
  private subscription: Subscription | null = null;

  readonly active = this.isActive.asReadonly();

  toggle(): void {
    if (this.isActive()) {
      this.stop();
    } else {
      this.start();
    }
  }

  start(): void {
    if (this.isActive()) {
      return;
    }
    if (!this.input.supported) {
      this.say(this.t('voice.unsupported'));
      return;
    }
    this.isActive.set(true);
    this.subscription = this.input.listen(this.lang()).subscribe({
      next: (text) => this.handle(text),
      error: () => this.stop(),
    });
    this.say(this.t('voice.listening'));
  }

  stop(): void {
    this.subscription?.unsubscribe();
    this.subscription = null;
    if (this.isActive()) {
      this.isActive.set(false);
      this.say(this.t('voice.stopped'));
    }
  }

  private handle(transcript: string): void {
    if (this.output.isSpeaking()) {
      return; // most likely our own voice coming back through the microphone
    }
    const phrases = this.i18n.translateObject('voice.commands') as Record<VoiceCommandId, string[]>;
    const command = new VoiceCommandMatcher<VoiceCommandId>(phrases).match(transcript);
    const page = command ? PAGES[command] : undefined;

    if (command && page) {
      void this.router.navigateByUrl(page);
      this.say(this.t('voice.opening', { page: this.t(`pages.${command}`) }));
      return;
    }
    switch (command) {
      case 'help':
        this.say(this.t('voice.help'));
        break;
      case 'readPage':
        this.say(this.mainText());
        break;
      case 'logout':
        void this.auth.logout().then(() => this.router.navigateByUrl('/'));
        this.say(this.t('app.loggedOut'));
        break;
      case 'stop':
        this.stop();
        break;
      default:
        this.say(this.t('voice.notUnderstood', { text: transcript.trim() }));
    }
  }

  private mainText(): string {
    const main = this.document.getElementById('main-content');
    return (main?.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  private say(text: string): void {
    void this.announcer.announce(text);
    this.output.speak(text, this.lang());
  }

  private t(key: string, params?: Record<string, unknown>): string {
    return this.i18n.translate(key, params);
  }

  private lang(): string {
    return speechLang(this.i18n.getActiveLang());
  }
}
