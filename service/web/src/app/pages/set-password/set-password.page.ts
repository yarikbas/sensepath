import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { focusFirstInvalid, serviceErrorKey } from '../form-utils';

/**
 * Target of the link in a letter: /set-password?userId=…&token=…
 * Finishes a registration and replaces a forgotten password.
 */
@Component({
  selector: 'app-set-password-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
  ],
  templateUrl: './set-password.page.html',
  styleUrl: '../auth-form.scss',
})
export class SetPasswordPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly i18n = inject(TranslocoService);
  private readonly params = inject(ActivatedRoute).snapshot.queryParamMap;
  private readonly formRef = viewChild.required<ElementRef<HTMLFormElement>>('formEl');

  private readonly userId = this.params.get('userId') ?? '';
  private readonly token = this.params.get('token') ?? '';

  protected readonly form = inject(FormBuilder).nonNullable.group({
    password: ['', Validators.required],
  });
  protected readonly badLink = signal(!this.userId || !this.token);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected async submit(): Promise<void> {
    // The button stays focusable while it waits, so it still gets clicks.
    if (this.busy()) {
      return;
    }
    this.error.set(null);
    if (this.form.invalid) {
      this.showInvalid();
      return;
    }
    this.busy.set(true);
    try {
      await this.auth.setPassword(this.userId, this.token, this.form.getRawValue().password);
      void this.announcer.announce(this.i18n.translate('auth.passwordSaved'));
      await this.router.navigateByUrl('/');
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
      const rules = broken.map((code) => this.i18n.translate(`passwordRules.${code}`)).join(', ');
      this.form.controls.password.setErrors({ rules });
      this.showInvalid();
    } else {
      this.badLink.set(true);
    }
  }

  private showInvalid(): void {
    this.form.markAllAsTouched();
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
