import { InjectionToken } from '@angular/core';

/** How often the list is refreshed while photos are being cleaned. */
export const IMAGE_POLL_MS = new InjectionToken<number>('IMAGE_POLL_MS', {
  factory: () => 3000,
});

/** How long the person waits for the cleaning before they are told to come back later. */
export const PHOTO_WAIT_MS = new InjectionToken<number>('PHOTO_WAIT_MS', {
  factory: () => 120_000,
});
