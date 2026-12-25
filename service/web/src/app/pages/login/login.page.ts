import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { focusFirstInvalid, safeReturnUrl, serviceErrorKey } from '../form-utils';
import { Dictate } from '../../core/dictation/dictate';

/** Signs in with three words from a letter; an ordinary password is there for those who have set one. */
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
  private readonly route = inject(ActivatedRoute).snapshot.queryParamMap;
  private readonly returnUrl = this.route.get('returnUrl');
  /** The person was brought here because their session ended on its own, not by choosing to sign in. */
  protected readonly sessionEnded = this.route.get('ended') === '1';
  private readonly focus = injectFocusAfterRender();
  private readonly formRef = viewChild.required<ElementRef<HTMLFormElement>>('formEl');

  protected readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: [{ value: '', disabled: true }, Validators.required],
  });
  protected readonly withPassword = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  protected choose(withPassword: boolean): void {
    const { password } = this.form.controls;
    this.withPassword.set(withPassword);
    this.error.set(null);
    if (withPassword) {
      password.enable();
    } else {
      password.reset();
      password.disable();
    }
    // The pressed button gives way to another one.
    this.focus(
      withPassword && this.form.controls.email.valid
        ? 'input[type="password"]'
        : 'input[type="email"]',
    );
  }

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
    const { email, password } = this.form.getRawValue();
    try {
      if (this.withPassword()) {
        await this.auth.login(email.trim(), password);
        await this.router.navigateByUrl(safeReturnUrl(this.returnUrl));
      } else {
        await this.auth.askForCode(email.trim());
        await this.router.navigate(['/confirm'], {
          queryParams: { returnUrl: this.returnUrl },
        });
      }
    } catch (e) {
      this.error.set(this.explain(e));
    } finally {
      this.busy.set(false);
    }
  }

  private explain(e: unknown): string {
    const service = serviceErrorKey(e);
    if (service || !this.withPassword()) {
      return service ?? 'auth.networkError';
    }
    const blocked = e instanceof HttpErrorResponse && e.status === 403;
    return blocked ? 'auth.blocked' : 'auth.invalidCredentials';
  }
}
