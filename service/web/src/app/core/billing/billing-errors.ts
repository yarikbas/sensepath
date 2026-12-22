import { HttpErrorResponse } from '@angular/common/http';
import { isNetworkError } from '../../pages/form-utils';

/** Codes from the billing service's problem details (`code` extension) that have their own text. */
const KNOWN = new Set(['BeneficiaryNotFound', 'InvalidMonths', 'TooManyCredits']);

/** i18n key of the message to show for a failed billing call. */
export function billingErrorKey(error: unknown): string {
  if (isNetworkError(error)) {
    return 'common.networkError';
  }
  if (error instanceof HttpErrorResponse) {
    if (error.status === 429) {
      return 'billingErrors.TooManyAttempts';
    }
    const code = (error.error as { code?: unknown } | null)?.code;
    if (typeof code === 'string' && KNOWN.has(code)) {
      return `billingErrors.${code}`;
    }
  }
  return 'billingErrors.Unknown';
}

/** True when another service refused an action because the trial or subscription ended (HTTP 402). */
export function isSubscriptionRequired(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 402;
}
