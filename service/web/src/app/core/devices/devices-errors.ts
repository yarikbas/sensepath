import { HttpErrorResponse } from '@angular/common/http';
import { commonErrorKey } from '../../pages/form-utils';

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
  'ConfigurationNameTaken',
  'ConfigurationChanged',
  'InvalidConfigurationName',
  'NothingInConfiguration',
  'NothingKnown',
  'SubscriptionRequired',
]);

/** i18n key of the message to show for a failed devices call. */
export function devicesErrorKey(error: unknown): string {
  const common = commonErrorKey(error);
  if (common) {
    return common;
  }
  if (error instanceof HttpErrorResponse) {
    if (error.status === 404 || error.status === 403) {
      return 'common.notFound';
    }
    // The answer to a file download is a blob, so its code cannot be read here.
    if (error.status === 402) {
      return 'devicesErrors.SubscriptionRequired';
    }
    const code = (error.error as { code?: unknown } | null)?.code;
    if (typeof code === 'string' && KNOWN.has(code)) {
      return `devicesErrors.${code}`;
    }
  }
  return 'devicesErrors.Unknown';
}
