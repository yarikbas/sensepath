import { HttpErrorResponse } from '@angular/common/http';
import { Component, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { Letter } from '../../core/auth/letter';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { serviceErrorKey } from '../form-utils';
import { LetterSent } from '../spoken-code/letter-sent';
import { SpokenCode } from '../spoken-code/spoken-code';
import { Icon } from '../../core/ui/icon';

/** Deletes the account with all its data (`/profile/delete`) after the words from a letter are said. */
@Component({
  selector: 'app-delete-account-page',
  imports: [Icon, LetterSent, ReactiveFormsModule, MatButtonModule, SpokenCode, TranslocoPipe],
  templateUrl: './delete-account.page.html',
  styleUrl: './delete-account.page.scss',
})
export class DeleteAccountPage {
  private readonly auth = inject(AuthService);
  private readonly focus = injectFocusAfterRender();
  private readonly words = viewChild(SpokenCode);
  private readonly letter = inject(Letter);

  /** Kept here: the session ends together with the account. */
  protected readonly email = this.auth.user()?.email ?? '';
  protected readonly form = inject(FormBuilder).nonNullable.group({
    code: ['', Validators.required],
  });
  protected readonly state = signal<'closed' | 'asking' | 'deleted'>('closed');
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  /** Somebody must stay who can run the site: an admin hands the role over first. */
  protected readonly isAdmin = this.auth.roles().includes('admin');

  constructor() {
    // Words that ran out confirm nothing: the person starts again instead of saying them in vain.
    effect(() => {
      if (this.letter.expired() && untracked(this.state) === 'asking') {
        untracked(() => {
          this.close();
          this.error.set('code.expired');
        });
      }
    });
  }

  protected async open(): Promise<void> {
    await this.run(async () => {
      try {
        await this.auth.askForDeletionCode();
      } catch (e) {
        // No new letter may be sent, but the words of the last one still work.
        if (
          serviceErrorKey(e) === 'auth.letterLimit' &&
          this.letter.sent()?.purpose === 'deletion'
        ) {
          this.ask();
        }
        throw e;
      }
      this.ask();
    });
  }

  protected close(): void {
    this.form.reset();
    this.error.set(null);
    this.state.set('closed');
    this.focus('button.open');
  }

  protected async submit(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.words()?.focus();
      return;
    }
    await this.run(async () => {
      await this.auth.deleteAccount(this.form.getRawValue().code);
      this.form.reset();
      this.state.set('deleted');
    });
  }

  private ask(): void {
    this.state.set('asking');
    // The pressed button is gone, so the focus goes to what replaced it.
    this.focus('app-spoken-code input');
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
      if (e instanceof HttpErrorResponse && e.status === 400 && this.state() === 'asking') {
        this.words()?.refuse();
      } else {
        this.error.set(serviceErrorKey(e) ?? 'common.networkError');
      }
    } finally {
      this.busy.set(false);
    }
  }
}
