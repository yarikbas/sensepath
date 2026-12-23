import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { focusFirstInvalid, serviceErrorKey } from '../form-utils';
import { Dictate } from '../../core/dictation/dictate';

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
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
  ],
  templateUrl: './register.page.html',
  styleUrl: '../auth-form.scss',
})
export class RegisterPage {
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(TranslocoService);
  private readonly focus = injectFocusAfterRender();
  private readonly formRef = viewChild.required<ElementRef<HTMLFormElement>>('formEl');

  protected readonly form = inject(FormBuilder).nonNullable.group({
    displayName: ['', Validators.required],
    email: ['', [Validators.required, Validators.email]],
    disclaimer: [false, Validators.requiredTrue],
  });
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  /** Address the letter with the link was sent to; the form is replaced by a notice. */
  protected readonly sentTo = signal<string | null>(null);

  protected async submit(): Promise<void> {
    // The button stays focusable while it waits, so it still gets clicks.
    if (this.busy()) {
      return;
    }
    this.error.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      focusFirstInvalid(this.formRef().nativeElement);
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
      this.sentTo.set(email.trim());
      // The form is gone together with the pressed button.
      this.focus('#register-title');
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
