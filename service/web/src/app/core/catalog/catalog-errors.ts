import { HttpErrorResponse } from '@angular/common/http';
import { isNetworkError } from '../../pages/form-utils';

/** Codes from the catalog's problem details (`code` extension) that have their own text. */
const KNOWN = new Set([
  'ClassKeyTaken',
  'InvalidClassKey',
  'ClassNotFound',
  'DatasetLocked',
  'UnsupportedImageType',
  'FileTooLarge',
  'EmptyFile',
  'UploadMissing',
  'NoClasses',
  'NoPhotos',
  'PhotosProcessing',
  'WrongStatus',
  'InvalidNote',
  'UnknownLabel',
  'TooFewPhotos',
  'PersonalItemNeedsOneClass',
]);

/** i18n key of the message to show for a failed catalog call. */
export function catalogErrorKey(error: unknown): string {
  if (isNetworkError(error)) {
    return 'common.networkError';
  }
  if (error instanceof HttpErrorResponse) {
    if (error.status === 404 || error.status === 403) {
      return 'common.notFound';
    }
    const code = (error.error as { code?: unknown } | null)?.code;
    if (typeof code === 'string' && KNOWN.has(code)) {
      return `catalogErrors.${code}`;
    }
  }
  return 'catalogErrors.Unknown';
}
