import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { focusFirstInvalid, isNetworkError, safeReturnUrl } from '../form-utils';

@Component({
  selector: 'app-login-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
  ],
  templateUrl: './login.page.html',
  styleUrl: '../auth-form.scss',
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly formRef = viewChild.required<ElementRef<HTMLFormElement>>('formEl');

  protected readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly unconfirmed = signal(false);
  protected readonly resent = signal(false);

  protected async submit(): Promise<void> {
    this.error.set(null);
    this.unconfirmed.set(false);
    this.resent.set(false);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      focusFirstInvalid(this.formRef().nativeElement);
      return;
    }
    this.busy.set(true);
    try {
      const { email, password } = this.form.getRawValue();
      await this.auth.login(email.trim(), password);
      await this.router.navigateByUrl(
        safeReturnUrl(this.route.snapshot.queryParamMap.get('returnUrl')),
      );
    } catch (e) {
      if (isEmailNotConfirmed(e)) {
        this.unconfirmed.set(true);
        this.error.set('auth.emailNotConfirmed');
      } else {
        this.error.set(isNetworkError(e) ? 'auth.networkError' : 'auth.invalidCredentials');
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected async resend(): Promise<void> {
    await this.auth
      .resendConfirmation(this.form.controls.email.value.trim())
      .catch(() => undefined);
    this.resent.set(true);
  }
}

function isEmailNotConfirmed(e: unknown): boolean {
  return (
    e instanceof HttpErrorResponse &&
    e.status === 403 &&
    (e.error as { code?: string } | null)?.code === 'EmailNotConfirmed'
  );
}
