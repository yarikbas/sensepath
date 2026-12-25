import { Component, inject, signal, viewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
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
    RouterLink,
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
      const { displayName, email } = this.form.getRawValue();
      await this.auth.register({
        displayName: displayName.trim(),
        email: email.trim(),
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
    const details = Object.values(problem?.errors ?? {})
      .flat()
      .join(', ');
    return this.i18n.translate('auth.registrationFailed', { details });
  }
}
