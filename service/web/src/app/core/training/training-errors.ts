import { HttpErrorResponse } from '@angular/common/http';
import { isNetworkError } from '../../pages/form-utils';

/** Codes from the training service's problem details (`code` extension) that have their own text. */
const KNOWN = new Set([
  'AlreadyTraining',
  'InvalidEpochs',
  'WrongStatus',
  'SubscriptionRequired',
  'NoComputer',
  'TooManyComputers',
  'InvalidComputerName',
]);

/** i18n key of the message to show for a failed training call. */
export function trainingErrorKey(error: unknown): string {
  if (isNetworkError(error)) {
    return 'common.networkError';
  }
  if (error instanceof HttpErrorResponse) {
    if (error.status === 404 || error.status === 403) {
      return 'common.notFound';
    }
    const code = (error.error as { code?: unknown } | null)?.code;
    if (typeof code === 'string' && KNOWN.has(code)) {
      return `trainingErrors.${code}`;
    }
  }
  return 'trainingErrors.Unknown';
}
