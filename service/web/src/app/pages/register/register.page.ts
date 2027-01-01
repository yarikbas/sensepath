import { Component, effect, inject, signal, viewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { goodPassword, mailAddress, notBlank } from '../../core/auth/typed';
import { serviceErrorKey } from '../form-utils';
import { Dictate } from '../../core/dictation/dictate';
import { ShowPassword } from '../../core/ui/show-password';
import { Part, Parts } from '../../core/screens/parts';

interface ProblemDetails {
  errors?: Record<string, string[]>;
}

@Component({
  selector: 'app-register-page',
  imports: [
    ShowPassword,
    Dictate,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    Part,
    Parts,
    TranslocoPipe,
  ],
  templateUrl: './register.page.html',
  styleUrl: '../auth-form.scss',
})
export class RegisterPage {
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(TranslocoService);
  private readonly router = inject(Router);
  protected readonly parts = viewChild.required(Parts);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    displayName: ['', notBlank],
    email: ['', [Validators.required, mailAddress]],
    password: ['', [Validators.required, goodPassword((codes) => this.named(codes))]],
  });
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  constructor() {
    // What was said about one question is out of place above the next one.
    effect(() => {
      this.parts().now();
      this.error.set(null);
    });
  }

  protected async submit(): Promise<void> {
    // The button stays focusable while it waits, so it still gets clicks.
    if (this.busy()) {
      return;
    }
    this.error.set(null);
    if (!this.parts().next()) {
      return;
    }
    this.busy.set(true);
    try {
      const { displayName, email, password } = this.form.getRawValue();
      await this.auth.register({
        displayName: displayName.trim(),
        email: email.trim(),
        password,
        preferredLanguage: this.i18n.getActiveLang(),
      });
      await this.router.navigateByUrl('/confirm');
    } catch (e) {
      this.error.set(this.describe(e));
    } finally {
      this.busy.set(false);
    }
  }

  /** Null when the field itself says what is wrong with it. */
  private describe(e: unknown): string | null {
    const service = serviceErrorKey(e);
    if (service) {
      return this.i18n.translate(service);
    }
    const problem = e instanceof HttpErrorResponse ? (e.error as ProblemDetails | null) : null;
    const errors = problem?.errors ?? {};
    const broken = Object.values(errors)
      .flat()
      .filter((code) => code.startsWith('PasswordToo') || code.startsWith('PasswordRequires'));
    if (broken.length > 0) {
      this.refuse('password', { rules: this.named(broken) }, 'password');
      return null;
    }
    const codes = Object.values(errors).flat();
    if (errors['email'] || codes.includes('InvalidEmail') || codes.includes('InvalidUserName')) {
      this.refuse('email', { email: true }, 'email');
      return null;
    }
    if (errors['displayName']) {
      this.refuse('displayName', { tooLong: true }, 'name');
      return null;
    }
    // The codes of the server are not for reading aloud.
    return this.i18n.translate('auth.registrationFailed');
  }

  /** The verdict of the server about one answer; the next key press clears it. */
  private refuse(
    name: keyof typeof this.form.controls,
    errors: ValidationErrors,
    part: string,
  ): void {
    const control = this.form.controls[name];
    control.setErrors(errors);
    control.markAsTouched();
    control.markAsDirty();
    this.parts().open(part);
  }

  private named(rules: readonly string[]): string {
    return rules.map((code) => this.i18n.translate(`passwordRules.${code}`)).join(', ');
  }
}
