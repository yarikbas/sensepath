import { HttpErrorResponse } from '@angular/common/http';
import { commonErrorKey } from '../../pages/form-utils';

/** Codes from the support service's problem details (`code` extension) that have their own text. */
const KNOWN = new Set([
  'InvalidSubject',
  'InvalidText',
  'TicketClosed',
  'TicketTaken',
  'InvalidQuestion',
  'InvalidTitle',
]);

/** i18n key of the message to show for a failed support call. */
export function supportErrorKey(error: unknown): string {
  const common = commonErrorKey(error);
  if (common) {
    return common;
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
