import { HttpErrorResponse } from '@angular/common/http';
import { commonErrorKey } from '../../pages/form-utils';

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
  'InvalidCredit',
  'InvalidBox',
  'TooManyBoxes',
  'TooFewPhotos',
  'PersonalItemNeedsOneClass',
  'ConsentRequired',
  'NoBoxes',
  'StarterNotReady',
  'LibraryClass',
  'InvalidName',
  'SameClassTwice',
  'InvalidRefusal',
  'PhotoTaken',
  'PhotoTakenBack',
]);

interface Message {
  key: string;
  params?: Record<string, unknown>;
}

/** Why a dataset cannot go on: names the things that have no photos. */
export function checkProblem(error: unknown): Message {
  const body = error instanceof HttpErrorResponse ? error.error : null;
  if (body?.code === 'ClassWithoutPhotos') {
    return { key: 'check.classWithoutPhotos', params: { classes: body.classes.join(', ') } };
  }
  return { key: catalogErrorKey(error) };
}

/** The photo waits for this annotator no longer: another one has decided about it, or its owner took it back. */
export function lostPhoto(error: unknown): 'taken' | 'takenBack' | null {
  const code = error instanceof HttpErrorResponse ? error.error?.code : null;
  return code === 'PhotoTaken' ? 'taken' : code === 'PhotoTakenBack' ? 'takenBack' : null;
}

/** i18n key of the message to show for a failed catalog call. */
export function catalogErrorKey(error: unknown): string {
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
      return `catalogErrors.${code}`;
    }
  }
  return 'catalogErrors.Unknown';
}
