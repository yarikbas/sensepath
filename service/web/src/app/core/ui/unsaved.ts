import { Injector, inject } from '@angular/core';
import { CanDeactivateFn } from '@angular/router';
import { AuthService } from '../auth/auth.service';

/** A page whose changes are lost when the person leaves it. */
export interface MayHaveUnsaved {
  hasUnsaved(): boolean;
  /** Saves the changes; a page that has it offers it instead of a way back. */
  save?(): Promise<unknown>;
  /** What exactly is lost, if it is not settings: a translation key. */
  readonly unsavedText?: string;
}

/** Changes used to disappear silently: a person who does not see the form could not notice it. */
export const unsavedGuard: CanDeactivateFn<MayHaveUnsaved> = async (page) => {
  // Who has signed out cannot save anything any more.
  if (!page.hasUnsaved() || !inject(AuthService).isAuthenticated()) {
    return true;
  }
  const injector = inject(Injector);
  // The routes are loaded first of all, a dialog is rarely needed.
  const { Confirm } = await import('./confirm');
  const confirm = injector.get(Confirm);
  if (page.save) {
    const answer = await confirm.choose({
      title: 'configuration.saveFirst',
      text: page.unsavedText ?? 'unsaved.text',
      action: 'common.save',
      refuse: 'common.doNotSave',
    });
    if (answer) await page.save();
    // What could not be saved is still on the page, next to the reason.
    return answer === false || (answer === true && !page.hasUnsaved());
  }
  return confirm.ask({
    title: 'unsaved.title',
    text: page.unsavedText ?? 'unsaved.text',
    action: 'unsaved.leave',
  });
};
