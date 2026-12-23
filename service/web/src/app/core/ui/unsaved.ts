import { Injector, inject } from '@angular/core';
import { CanDeactivateFn } from '@angular/router';

/** A page whose changes are lost when the person leaves it. */
export interface MayHaveUnsaved {
  hasUnsaved(): boolean;
}

/** Changes used to disappear silently: a person who does not see the form could not notice it. */
export const unsavedGuard: CanDeactivateFn<MayHaveUnsaved> = async (page) => {
  if (!page.hasUnsaved()) {
    return true;
  }
  const injector = inject(Injector);
  // The routes are loaded first of all, a dialog is rarely needed.
  const { Confirm } = await import('./confirm');
  return injector.get(Confirm).ask({
    title: 'unsaved.title',
    text: 'unsaved.text',
    action: 'unsaved.leave',
  });
};
