import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { focusFirstInvalid, serviceErrorKey } from '../form-utils';

/** Part of the profile page: deletes the account with all its data after the password is typed again. */
@Component({
  selector: 'app-delete-account',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
  ],
  templateUrl: './delete-account.html',
  styleUrl: './delete-account.scss',
})
export class DeleteAccount {
  private readonly auth = inject(AuthService);
  private readonly formRef = viewChild<ElementRef<HTMLFormElement>>('formEl');

  protected readonly form = inject(FormBuilder).nonNullable.group({
    password: ['', Validators.required],
  });
  protected readonly state = signal<'closed' | 'asking' | 'deleted'>('closed');
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);

  /** Somebody must stay who can run the site: an admin hands the role over first. */
  protected readonly isAdmin = this.auth.roles().includes('admin');

  protected open(): void {
    this.state.set('asking');
    // The pressed button is gone, so the focus goes to what replaced it.
    setTimeout(() => this.formRef()?.nativeElement.querySelector('input')?.focus());
  }

  protected close(): void {
    this.form.reset();
    this.error.set(null);
    this.state.set('closed');
  }

  protected async submit(): Promise<void> {
    this.error.set(null);
    if (this.form.invalid) {
      this.showInvalid();
      return;
    }
    this.busy.set(true);
    try {
      await this.auth.deleteAccount(this.form.getRawValue().password);
      this.form.reset();
      this.state.set('deleted');
    } catch (e) {
      if (e instanceof HttpErrorResponse && e.status === 400) {
        // The next key press clears the server's verdict.
        this.form.controls.password.setErrors({ wrong: true });
        this.showInvalid();
      } else {
        this.error.set(serviceErrorKey(e) ?? 'common.networkError');
      }
    } finally {
      this.busy.set(false);
    }
  }

  private showInvalid(): void {
    this.form.markAllAsTouched();
    focusFirstInvalid(this.formRef()!.nativeElement);
  }
}
