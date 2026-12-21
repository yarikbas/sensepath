import { HttpErrorResponse } from '@angular/common/http';
import { isNetworkError } from '../../pages/form-utils';

/** Codes from the devices service's problem details (`code` extension) that have their own text. */
const KNOWN = new Set([
  'InvalidLanguage',
  'InvalidVoice',
  'InvalidSpeechRate',
  'InvalidVolume',
  'InvalidThreshold',
  'InvalidClasses',
  'InvalidJoystick',
  'PackageNotReady',
  'SubscriptionRequired',
]);

/** i18n key of the message to show for a failed devices call. */
export function devicesErrorKey(error: unknown): string {
  if (isNetworkError(error)) {
    return 'common.networkError';
  }
  if (error instanceof HttpErrorResponse) {
    if (error.status === 404 || error.status === 403) {
      return 'common.notFound';
    }
    const code = (error.error as { code?: unknown } | null)?.code;
    if (typeof code === 'string' && KNOWN.has(code)) {
      return `devicesErrors.${code}`;
    }
  }
  return 'devicesErrors.Unknown';
}
