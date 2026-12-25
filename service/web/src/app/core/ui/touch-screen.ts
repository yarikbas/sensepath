import { InjectionToken } from '@angular/core';

/** The person works with a finger: a phone or a tablet, where there are no keys to press. */
export const TOUCH_SCREEN = new InjectionToken<boolean>('TOUCH_SCREEN', {
  providedIn: 'root',
  factory: () => globalThis.matchMedia?.('(pointer: coarse)').matches ?? false,
});
