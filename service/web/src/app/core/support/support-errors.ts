import { HttpErrorResponse } from '@angular/common/http';
import { isNetworkError } from '../../pages/form-utils';

/** Codes from the support service's problem details (`code` extension) that have their own text. */
const KNOWN = new Set(['InvalidSubject', 'InvalidText', 'TicketClosed']);

/** i18n key of the message to show for a failed support call. */
export function supportErrorKey(error: unknown): string {
  if (isNetworkError(error)) {
    return 'common.networkError';
  }
  if (error instanceof HttpErrorResponse) {
    const code = (error.error as { code?: unknown } | null)?.code;
    if (typeof code === 'string' && KNOWN.has(code)) {
      return `supportErrors.${code}`;
    }
    if (error.status === 404) {
      return 'supportErrors.NotFound';
    }
  }
  return 'supportErrors.Unknown';
}
