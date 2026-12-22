import { HttpErrorResponse } from '@angular/common/http';

/** Only same-site paths are allowed as a redirect target after login. */
export function safeReturnUrl(value: string | null): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/';
}

/** Moves keyboard/screen-reader focus to the first invalid control inside `form`. */
export function focusFirstInvalid(form: HTMLElement): void {
  form.querySelector<HTMLElement>('input.ng-invalid, mat-checkbox.ng-invalid input')?.focus();
}

export function isNetworkError(error: unknown): boolean {
  return error instanceof HttpErrorResponse && (error.status === 0 || error.status >= 500);
}

/** Message for failures that say nothing about what the person typed, or null. */
export function serviceErrorKey(error: unknown): string | null {
  if (error instanceof HttpErrorResponse && error.status === 429) {
    return 'auth.tooManyAttempts';
  }
  return isNetworkError(error) ? 'auth.networkError' : null;
}
