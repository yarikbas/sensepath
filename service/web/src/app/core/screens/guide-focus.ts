import { DOCUMENT, Injectable, inject } from '@angular/core';
import { Narrator } from '../narrator/narrator';
import { Control, Screen } from './screen';

/** Something the person may be using right now, so the focus is not taken from it. */
const IN_USE = 'main a, button, input, select, textarea, [role=dialog] *';

/** An action that cannot be undone is never one blind Enter away. */
const FINAL = '[data-voice-confirm]';

const MAIN = '.mat-mdc-unelevated-button, input, select, textarea';

/**
 * Enter alone leads through the first steps, also without the assistant: the next step of the home page
 * is chosen as soon as it is known, and after it the main button or the field of every page it leads to.
 * The assistant does the same by itself, and a screen reader of the person starts from the title.
 */
@Injectable({ providedIn: 'root' })
export class GuideFocus {
  private readonly narrator = inject(Narrator);
  private readonly screen = inject(Screen);
  private readonly document = inject(DOCUMENT);

  /** What was chosen for the person: pressing it goes on with the steps, anything else ends them. */
  private chosen: Element | null = null;
  private waiting = false;
  /** A step may end long after the press: the device is found, the server has answered. */
  private readonly changes = new MutationObserver(() => void this.follow());

  constructor() {
    this.document.addEventListener('click', (event) => this.onPress(event.target as Element), true);
  }

  /**
   * Chooses the next step once nothing moves any more. NVDA keeps a place of its own in the page: it follows
   * the focus, but what is drawn after that may take it back to the beginning, and Enter then presses nothing.
   */
  async arrive(): Promise<void> {
    await this.screen.settled();
    this.offer();
  }

  /** Chooses the next step of the home page; false when there is none or the person is busy. */
  offer(): boolean {
    return this.choose(this.screen.guide());
  }

  private onPress(target: Element): void {
    // Enter in a field presses the main button of its form.
    const isNext =
      this.chosen !== null &&
      (this.chosen.contains(target) || target.closest('form')?.contains(this.chosen));
    this.chosen = null;
    this.changes.disconnect();
    if (isNext) {
      this.changes.observe(this.document.body, {
        subtree: true,
        childList: true,
        attributeFilter: ['hidden', 'disabled'],
      });
      void this.follow();
    }
  }

  private async follow(): Promise<void> {
    if (this.waiting) return;
    this.waiting = true;
    await this.screen.settled();
    this.waiting = false;
    const start = this.screen.beginning();
    // On a page full of things, such as a dataset, only the main button or the field goes on with the steps.
    const isNext = start?.matches(MAIN) || !this.document.body.matches('.workspace');
    if (isNext) this.choose(start);
  }

  private choose(control: Control | null): boolean {
    if (!control || this.narrator.on() || this.narrator.hasOwnReader()) return false;
    const now = this.document.activeElement;
    if (now !== control && now?.matches(IN_USE)) return false;
    if (control.matches(FINAL)) return false;
    control.focus();
    this.chosen = control;
    return this.document.activeElement === control;
  }
}
