import { Component, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { Letter } from '../../core/auth/letter';
import { SpokenCode } from '../spoken-code/spoken-code';
import { safeReturnUrl, serviceErrorKey } from '../form-utils';

/** The person is back from the mailbox and says the three words: this confirms the device and signs in. */
@Component({
  selector: 'app-confirm-page',
  imports: [ReactiveFormsModule, RouterLink, MatButtonModule, SpokenCode, TranslocoPipe],
  template: `
    <section class="auth-form" aria-labelledby="confirm-title">
      <h1 id="confirm-title">{{ 'pages.confirm' | transloco }}</h1>
      @if (error(); as key) {
        <p class="form-error" role="alert">{{ key | transloco }}</p>
      }
      @if (letter.sent(); as sent) {
        <p>{{ 'code.sent' | transloco: { email: sent.email } }}</p>
        <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
          <app-spoken-code [control]="form.controls.code" (complete)="submit()" />
          <button mat-flat-button type="submit" [disabled]="busy()" disabledInteractive>
            {{ 'auth.submitLogin' | transloco }}
          </button>
        </form>
      } @else {
        <p>{{ 'code.noLetter' | transloco }}</p>
      }
      <a routerLink="/login">{{ 'code.otherEmail' | transloco }}</a>
    </section>
  `,
  styleUrl: '../auth-form.scss',
})
export class ConfirmPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly letter = inject(Letter);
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
      await this.router.navigateByUrl(
        safeReturnUrl(this.route.snapshot.queryParamMap.get('returnUrl')),
      );
    } catch (e) {
      const service = serviceErrorKey(e);
      if (service) {
        this.error.set(service);
      } else {
        this.words()?.refuse();
      }
    } finally {
      this.busy.set(false);
    }
  }
}
