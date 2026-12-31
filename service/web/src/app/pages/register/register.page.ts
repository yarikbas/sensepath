import { Component, inject, signal, viewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { serviceErrorKey } from '../form-utils';
import { Dictate } from '../../core/dictation/dictate';
import { Part, Parts } from '../../core/screens/parts';

interface ProblemDetails {
  errors?: Record<string, string[]>;
}

@Component({
  selector: 'app-register-page',
  imports: [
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
    displayName: ['', Validators.required],
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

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

  private describe(e: unknown): string {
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
      // Only the server knows the rules; the next key press clears its verdict.
      const rules = broken.map((code) => this.i18n.translate(`passwordRules.${code}`)).join(', ');
      this.form.controls.password.setErrors({ rules });
      this.form.controls.password.markAsTouched();
      this.form.controls.password.markAsDirty();
      this.parts().open('password');
      return this.i18n.translate('auth.passwordNeeds', { rules });
    }
    const codes = Object.values(errors).flat();
    if (errors['email'] || codes.includes('InvalidEmail') || codes.includes('InvalidUserName')) {
      this.parts().open('email');
      return this.i18n.translate('auth.invalidEmail');
    }
    if (errors['displayName']) {
      this.parts().open('name');
      return this.i18n.translate('auth.nameTooLong');
    }
    // The codes of the server are not for reading aloud.
    return this.i18n.translate('auth.registrationFailed');
  }
}
