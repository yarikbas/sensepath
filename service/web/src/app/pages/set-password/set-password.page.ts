import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { Letter } from '../../core/auth/letter';
import { goodPassword, mailAddress } from '../../core/auth/typed';
import { Dictate } from '../../core/dictation/dictate';
import { Part, Parts } from '../../core/screens/parts';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { focusFirstInvalid, serviceErrorKey } from '../form-utils';
import { LetterSent } from '../spoken-code/letter-sent';
import { ShowPassword } from '../../core/ui/show-password';
import { SpokenCode } from '../spoken-code/spoken-code';

/** Sets or replaces the password: first a letter with three words, then the words and the password. */
@Component({
  selector: 'app-set-password-page',
  imports: [
    ShowPassword,
    Dictate,
    LetterSent,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    Part,
    Parts,
    SpokenCode,
    TranslocoPipe,
  ],
  templateUrl: './set-password.page.html',
  styleUrl: '../auth-form.scss',
})
export class SetPasswordPage {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly i18n = inject(TranslocoService);
  private readonly focus = injectFocusAfterRender();
  private readonly fb = inject(FormBuilder).nonNullable;
  protected readonly letter = inject(Letter);
  /** Where the person was going before they found out that they need a new password. */
  private readonly returnUrl = inject(ActivatedRoute).snapshot.queryParamMap.get('returnUrl');
  protected readonly recoveryLetter = computed(() => {
    const sent = this.letter.sent();
    return sent?.purpose === 'password' ? sent : null;
  });
  private readonly formRef = viewChild.required<ElementRef<HTMLFormElement>>('formEl');
  protected readonly parts = viewChild(Parts);
  private readonly words = viewChild(SpokenCode);

  protected readonly ask = this.fb.group({
    email: [this.auth.user()?.email ?? '', [Validators.required, mailAddress]],
  });
  protected readonly form = this.fb.group({
    code: ['', Validators.required],
    password: ['', [Validators.required, goodPassword((codes) => this.named(codes))]],
  });
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected async send(): Promise<void> {
    if (this.ask.invalid) {
      this.ask.markAllAsTouched();
      this.focusInvalid();
      return;
    }
    await this.run(async () => {
      await this.auth.askForCode(this.ask.getRawValue().email.trim());
      // The form with the pressed button is gone.
      this.focus('app-spoken-code input');
    });
  }

  protected async submit(): Promise<void> {
    if (!this.parts()?.next()) {
      return;
    }
    await this.run(async () => {
      const { code, password } = this.form.getRawValue();
      await this.auth.setPassword(code, password);
      void this.announcer.announce(this.i18n.translate('auth.passwordSaved'));
      await (this.returnUrl
        ? this.router.navigate(['/login'], { queryParams: { returnUrl: this.returnUrl } })
        : this.router.navigateByUrl('/login'));
    });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    // The button stays focusable while it waits, so it still gets clicks.
    if (this.busy()) {
      return;
    }
    this.error.set(null);
    this.busy.set(true);
    try {
      await action();
    } catch (e) {
      this.explain(e);
    } finally {
      this.busy.set(false);
    }
  }

  private explain(e: unknown): void {
    const service = serviceErrorKey(e);
    const broken = brokenRules(e);
    if (service) {
      this.error.set(service);
    } else if (broken.length > 0) {
      // Only the server knows the rules; the next key press clears its verdict.
      this.form.controls.password.setErrors({ rules: this.named(broken) });
      this.form.markAllAsTouched();
      this.focus('input[autocomplete="new-password"]');
    } else {
      this.parts()?.open('code');
      this.focus('app-spoken-code input');
      this.words()?.refuse();
    }
  }

  private named(rules: readonly string[]): string {
    return rules.map((code) => this.i18n.translate(`passwordRules.${code}`)).join(', ');
  }

  private focusInvalid(): void {
    focusFirstInvalid(this.formRef().nativeElement);
  }
}

function brokenRules(e: unknown): string[] {
  const problem =
    e instanceof HttpErrorResponse
      ? (e.error as { errors?: Record<string, string[]> } | null)
      : null;
  return problem?.errors?.['password'] ?? [];
}
