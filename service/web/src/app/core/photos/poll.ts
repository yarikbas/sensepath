import { InjectionToken } from '@angular/core';

/** How often the list is refreshed while photos are being cleaned. */
export const IMAGE_POLL_MS = new InjectionToken<number>('IMAGE_POLL_MS', {
  factory: () => 3000,
});
