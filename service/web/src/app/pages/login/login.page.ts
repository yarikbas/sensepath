import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { focusFirstInvalid, safeReturnUrl, serviceErrorKey } from '../form-utils';
import { Dictate } from '../../core/dictation/dictate';

@Component({
  selector: 'app-login-page',
  imports: [
    Dictate,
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
  /** Address that was given for a new link. */
  protected readonly sentTo = signal<string | null>(null);

  protected async submit(): Promise<void> {
    // The button stays focusable while it waits, so it still gets clicks.
    if (this.busy()) {
      return;
    }
    this.error.set(null);
    this.sentTo.set(null);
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
      const blocked = e instanceof HttpErrorResponse && e.status === 403;
      this.error.set(serviceErrorKey(e) ?? (blocked ? 'auth.blocked' : 'auth.invalidCredentials'));
    } finally {
      this.busy.set(false);
    }
  }

  /** For a new account without a password, a forgotten password and a locked account alike. */
  protected async sendLink(): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.error.set(null);
    this.sentTo.set(null);
    const { email } = this.form.controls;
    if (email.invalid) {
      email.markAsTouched();
      focusFirstInvalid(this.formRef().nativeElement);
      return;
    }
    this.busy.set(true);
    try {
      await this.auth.sendLink(email.value.trim());
      this.sentTo.set(email.value.trim());
    } catch (e) {
      this.error.set(serviceErrorKey(e) ?? 'auth.networkError');
    } finally {
      this.busy.set(false);
    }
  }
}
