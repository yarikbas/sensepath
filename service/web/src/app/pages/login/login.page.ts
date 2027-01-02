import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal, viewChild, computed } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { mailAddress } from '../../core/auth/typed';
import { Letter } from '../../core/auth/letter';
import { serviceErrorKey } from '../form-utils';
import { Dictate } from '../../core/dictation/dictate';
import { ShowPassword } from '../../core/ui/show-password';
import { Part, Parts } from '../../core/screens/parts';

/** Checks the credentials before asking for the three words from the letter. */
@Component({
  selector: 'app-login-page',
  imports: [
    ShowPassword,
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
  templateUrl: './login.page.html',
  styleUrl: '../auth-form.scss',
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute).snapshot.queryParamMap;
  protected readonly returnUrl = this.route.get('returnUrl');
  /** The person was brought here because their session ended on its own, not by choosing to sign in. */
  protected readonly sessionEnded = this.route.get('ended') === '1';
  protected readonly parts = viewChild.required(Parts);
  private readonly letter = inject(Letter);
  /** A letter of a sign-in was sent from this browser and its words still work. */
  protected readonly waiting = computed(() => this.letter.sent()?.purpose === 'login');

  protected readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, mailAddress]],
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
    if (this.form.invalid) {
      // Enter came before the question about the password was drawn: it is asked, not sent empty.
      this.parts().open('password');
      return;
    }
    this.busy.set(true);
    const { email, password } = this.form.getRawValue();
    try {
      await this.auth.login(email.trim(), password);
      await this.router.navigate(['/confirm'], { queryParams: { returnUrl: this.returnUrl } });
    } catch (e) {
      this.error.set(this.explain(e));
    } finally {
      this.busy.set(false);
    }
  }

  private explain(e: unknown): string {
    const service = serviceErrorKey(e);
    if (service) return service;
    if (e instanceof HttpErrorResponse) {
      if (e.status === 403) return 'auth.blocked';
      if (e.status === 401) return 'auth.invalidCredentials';
    }
    return 'auth.networkError';
  }
}
