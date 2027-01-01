import { HttpErrorResponse } from '@angular/common/http';
import { commonErrorKey } from '../../pages/form-utils';

/** Codes from the training service's problem details (`code` extension) that have their own text. */
const KNOWN = new Set([
  'AlreadyTraining',
  'InvalidEpochs',
  'WrongStatus',
  'SubscriptionRequired',
  'NoComputer',
  'NoServer',
  'TooManyComputers',
  'InvalidComputerName',
  'InvalidModelName',
  'InvalidAuthor',
  'AuthorRequired',
  'QualityTooLow',
  'UnknownPurpose',
  'TakenDown',
  'NotShared',
  'InvalidReason',
]);

/** Reasons the service itself gives for a failed job; other reasons are the worker's own words. */
const JOB_FAILURES = new Set([
  'NoSignOfLife',
  'NobodyTookIt',
  'ComputerDisconnected',
  'InvalidResult',
  'TooFewPhotos',
  'PhotosMissing',
]);

/** i18n key that explains why a job failed, or null when there are only the worker's own words. */
export function jobFailureKey(reason: string | null): string | null {
  return reason !== null && JOB_FAILURES.has(reason) ? `jobFailures.${reason}` : null;
}

/** i18n key of the message to show for a failed training call. */
export function trainingErrorKey(error: unknown): string {
  const common = commonErrorKey(error);
  if (common) {
    return common;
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
