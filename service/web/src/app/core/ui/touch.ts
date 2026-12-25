import { DOCUMENT, InjectionToken, inject } from '@angular/core';

/** A phone or a tablet without a keyboard and a mouse: there are no keys to tell about. */
export const TOUCH_ONLY = new InjectionToken<boolean>('TOUCH_ONLY', {
  providedIn: 'root',
  factory: () =>
    inject(DOCUMENT).defaultView?.matchMedia?.('(hover: none) and (pointer: coarse)').matches ??
    false,
});
