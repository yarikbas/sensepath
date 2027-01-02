import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AssistantSwitch } from '../../core/assistant/assistant-switch';
import { AuthService } from '../../core/auth/auth.service';
import { Letter } from '../../core/auth/letter';
import { VoiceControlService } from '../../core/voice/voice-control.service';
import { LetterSent } from '../spoken-code/letter-sent';
import { SpokenCode } from '../spoken-code/spoken-code';
import { safeReturnUrl, serviceErrorKey } from '../form-utils';

/** The person is back from the mailbox and says the three words: this confirms the device and signs in. */
@Component({
  selector: 'app-confirm-page',
  imports: [
    LetterSent,
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    SpokenCode,
    TranslocoPipe,
  ],
  template: `
    <section class="auth-form" aria-labelledby="confirm-title">
      <h1 id="confirm-title">{{ 'pages.confirm' | transloco }}</h1>
      @if (error(); as key) {
        <p class="form-error" role="alert">{{ key | transloco }}</p>
      }
      @if (loginLetter(); as sent) {
        <app-letter-sent [email]="sent.email" [known]="true" />
        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <app-spoken-code [control]="form.controls.code" (complete)="submit()" />
          <button mat-flat-button type="submit" [disabled]="busy()" disabledInteractive>
            {{ 'auth.submitLogin' | transloco }}
          </button>
        </form>
      } @else if (letter.expired()) {
        <p class="form-error" role="alert">{{ 'code.expired' | transloco }}</p>
      } @else {
        <p>{{ 'code.noLetter' | transloco }}</p>
      }
      <div class="choices">
        <a routerLink="/login">{{ 'code.otherEmail' | transloco }}</a>
        @if (!loginLetter()) {
          <a routerLink="/register">{{ 'pages.register' | transloco }}</a>
        }
      </div>
    </section>
  `,
  styleUrl: '../auth-form.scss',
})
export class ConfirmPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly assistant = inject(AssistantSwitch);
  private readonly voice = inject(VoiceControlService);
  protected readonly letter = inject(Letter);
  protected readonly loginLetter = computed(() => {
    const sent = this.letter.sent();
    return sent?.purpose === 'login' ? sent : null;
  });
  private readonly i18n = inject(TranslocoService);
  private readonly words = viewChild(SpokenCode);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    code: ['', Validators.required],
  });
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected async submit(): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.error.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.words()?.focus();
      return;
    }
    this.busy.set(true);
    try {
      await this.auth.confirmCode(this.form.getRawValue().code);
      if (this.assistant.on()) {
        void this.voice.tell(this.i18n.translate('code.welcome'));
      }
      await this.leave();
    } catch (e) {
      const service = serviceErrorKey(e);
      if (service) {
        this.error.set(service);
      } else if (await this.auth.joinSession()) {
        // The words work once: said in another tab, they have let the person in there.
        await this.leave();
      } else {
        this.words()?.refuse();
      }
    } finally {
      this.busy.set(false);
    }
  }

  private async leave(): Promise<void> {
    const wanted = this.route.snapshot.queryParamMap.get('returnUrl');
    await this.router.navigateByUrl(safeReturnUrl(wanted));
  }
}
