import { CanDeactivateFn } from '@angular/router';

/** The page of a configuration asks about unsaved changes, but not on the way to a thing for it. */
export interface MayStay {
  mayLeave(url: string): Promise<boolean>;
}

export const configurationGuard: CanDeactivateFn<MayStay> = (page, _route, _now, next) =>
  page.mayLeave(next.url);
