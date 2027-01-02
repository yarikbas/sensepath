import { DOCUMENT, DestroyRef, Injectable, inject } from '@angular/core';
import { Narrator } from '../narrator/narrator';
import { isTextField } from '../screens/screen';
import { AssistantSwitch } from './assistant-switch';

const HOLD_MS = 1000;
/** Here a short press has its own meaning. */
const OWN_SPACE = 'input, select, textarea, summary';

/**
 * The biggest key of the keyboard, which everybody finds without looking: held for a second it turns
 * the assistant on or off, wherever the person is. A short press says the last words again to those
 * to whom the site reads itself; for the others it does what it does on any site.
 */
@Injectable({ providedIn: 'root' })
export class SpaceBar {
  private readonly assistant = inject(AssistantSwitch);
  private readonly narrator = inject(Narrator);
  private readonly document = inject(DOCUMENT);

  private timer: ReturnType<typeof setTimeout> | undefined;
  private isDown = false;
  private wasHeld = false;
  /** Puts the text of a field back as it was before the key has written a space. */
  private undo: () => void = () => undefined;

  constructor() {
    const listeners = new AbortController();
    const { signal } = listeners;
    this.document.addEventListener('keydown', (e) => this.onDown(e), { signal, capture: true });
    this.document.addEventListener('keyup', (e) => this.onUp(e), { signal, capture: true });
    this.document.defaultView?.addEventListener('blur', () => this.release(), { signal });
    inject(DestroyRef).onDestroy(() => {
      listeners.abort();
      this.release();
    });
  }

  private onDown(event: KeyboardEvent): void {
    if (event.key !== ' ' || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {
      this.release();
      return;
    }
    const target = event.target as Element;
    if (event.repeat && this.isDown) {
      event.preventDefault();
      return;
    }
    this.release();
    this.isDown = true;
    this.wasHeld = false;
    this.undo = remember(target);
    this.timer = setTimeout(() => {
      this.wasHeld = true;
      this.undo();
      this.assistant.toggle();
    }, HOLD_MS);
    if (this.repeats(target)) {
      event.preventDefault();
    }
  }

  private onUp(event: KeyboardEvent): void {
    if (event.key !== ' ' || !this.isDown) {
      return;
    }
    const { wasHeld } = this;
    this.release();
    if (wasHeld) {
      // Otherwise the button that has the focus would be pressed as well.
      event.preventDefault();
    } else if (this.repeats(event.target as Element)) {
      event.preventDefault();
      this.narrator.repeat();
    }
  }

  private repeats(target: Element): boolean {
    return this.narrator.mode() === 'all' && !target.matches?.(OWN_SPACE);
  }

  private release(): void {
    clearTimeout(this.timer);
    this.isDown = false;
  }
}

function remember(target: Element): () => void {
  if (!isTextField(target)) {
    return () => undefined;
  }
  const field = target as HTMLInputElement;
  const { value } = field;
  return () => {
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  };
}
