import { ElementRef, Injector, afterNextRender, inject } from '@angular/core';

/**
 * For actions that remove the pressed button from the page: without this the keyboard focus falls
 * back to the start of the page and a blind person has to find the place again.
 * Returns a function that focuses the first match of the selector inside the component once the
 * page has been redrawn. Text (a heading, a status) needs `tabindex="-1"`.
 */
export function injectFocusAfterRender(): (selector: string) => void {
  const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  const injector = inject(Injector);
  return (selector) =>
    afterNextRender(() => host.querySelector<HTMLElement>(selector)?.focus(), { injector });
}
