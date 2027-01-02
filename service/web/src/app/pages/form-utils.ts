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

/** Message for failures that every section explains alike, or null. */
export function commonErrorKey(error: unknown): string | null {
  if (isNetworkError(error)) {
    return 'common.networkError';
  }
  if (error instanceof HttpErrorResponse && error.status === 429) {
    return 'common.tooFast';
  }
  const code =
    error instanceof HttpErrorResponse ? (error.error as { code?: unknown } | null)?.code : null;
  return code === 'Conflict' ? 'common.conflict' : null;
}

/** Message for failures that say nothing about what the person typed, or null. */
export function serviceErrorKey(error: unknown): string | null {
  if (error instanceof HttpErrorResponse && error.status === 429) {
    const code = (error.error as { code?: unknown } | null)?.code;
    // Without a code it is the gateway: too many requests from one address within a minute.
    return code === 'LetterLimit'
      ? 'auth.letterLimit'
      : code === 'TooManyAttempts'
        ? 'auth.locked'
        : 'auth.tooManyAttempts';
  }
  return isNetworkError(error) ? 'auth.networkError' : null;
}
