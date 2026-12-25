import { DOCUMENT, Injectable, effect, inject } from '@angular/core';
import { Narrator } from '../narrator/narrator';
import { Back } from './back';
import { Control, Screen, isDial, isTextField, keyName } from './screen';

const BOXES = 'input[type=checkbox], input[type=radio]';
/** The place where the key is written: a box itself is too small for it. */
const FACE = 'mat-checkbox, mat-radio-button, mat-slide-toggle, label';
const ARROWS: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };

/**
 * The keys of a person to whom the site reads itself: Enter and digits press what is on the screen,
 * the arrows walk over it, Space repeats, Escape goes back. A screen reader has keys of its own, so
 * with one the site leaves the keyboard alone.
 */
@Injectable({ providedIn: 'root' })
export class PageKeys {
  private readonly narrator = inject(Narrator);
  private readonly screen = inject(Screen);
  private readonly back = inject(Back);
  private readonly document = inject(DOCUMENT);

  private listeners: AbortController | null = null;
  private readonly observer = new MutationObserver(() => this.mark());
  private marked: Element[] = [];

  constructor() {
    effect(() => {
      this.stop();
      if (this.narrator.mode() === 'all') {
        this.start();
      }
    });
  }

  private start(): void {
    this.listeners = new AbortController();
    const { signal } = this.listeners;
    this.document.addEventListener('keydown', (e) => this.onKey(e), { signal });
    this.observer.observe(this.document.body, {
      subtree: true,
      childList: true,
      attributeFilter: ['hidden', 'disabled', 'aria-disabled'],
    });
    this.mark();
  }

  private stop(): void {
    this.listeners?.abort();
    this.listeners = null;
    this.observer.disconnect();
    this.show([]);
  }

  /** Writes on every button the key that presses it. */
  private mark(): void {
    this.show(this.screen.keyed());
  }

  private show(controls: Control[]): void {
    const faces = controls.map((el) => el.closest(FACE) ?? el);
    this.marked.filter((el) => !faces.includes(el)).forEach((el) => el.removeAttribute('data-key'));
    faces.forEach((el, i) => {
      if (el.getAttribute('data-key') !== keyName(i)) {
        el.setAttribute('data-key', keyName(i));
      }
    });
    this.marked = faces;
  }

  private onKey(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.altKey || event.metaKey || event.shiftKey) {
      return;
    }
    if (!event.ctrlKey && this.act(event.key)) {
      event.preventDefault();
    }
  }

  /** Returns false for a key that has its usual meaning here. */
  private act(key: string): boolean {
    const focused = this.document.activeElement ?? this.document.body;
    const isTyping = isTextField(focused);
    if (key in ARROWS) {
      return !this.isInsideText(focused, ARROWS[key]) && this.walk(focused, ARROWS[key]);
    }
    switch (key) {
      case 'Escape':
        this.narrator.stop();
        this.back.go();
        return this.back.way() !== null;
      case ' ':
        if (isTyping || focused.matches(`${BOXES}, select`)) {
          return false;
        }
        this.narrator.repeat();
        return true;
      case 'Enter':
        return this.enter(focused);
      case 'ArrowLeft':
      case 'ArrowRight':
        return (
          focused instanceof HTMLSelectElement && choose(focused, key === 'ArrowLeft' ? -1 : 1)
        );
    }
    const control = /^[1-9]$/.test(key) && !isTyping ? this.screen.keyed()[+key - 1] : undefined;
    if (control) {
      this.press(control);
    }
    return control !== undefined;
  }

  private enter(focused: Element): boolean {
    // The person has decided: what comes of it must not wait for the end of the old words.
    this.narrator.stop();
    if (focused.matches(BOXES)) {
      (focused as HTMLElement).click();
      return true;
    }
    const hasOwnEnter =
      this.screen.controls().includes(focused as Control) || focused.closest('button, a[href]');
    if (hasOwnEnter && !isDial(focused)) {
      return false;
    }
    const [main] = this.screen.keyed();
    if (main) {
      this.press(main);
    }
    return main !== undefined;
  }

  private press(control: Control): void {
    this.narrator.stop();
    control.focus();
    if (!isDial(control)) {
      control.click();
    }
  }

  private walk(from: Element, step: number): boolean {
    const controls = this.screen.controls();
    const index = controls.indexOf(from as Control);
    const next = index < 0 ? controls.at(step > 0 ? 0 : -1) : controls[index + step];
    if (next) {
      next.focus();
    } else {
      this.narrator.repeat();
    }
    return true;
  }

  /** In a long text the arrows move the cursor until its end. */
  private isInsideText(el: Element, step: number): boolean {
    return (
      el instanceof HTMLTextAreaElement &&
      (step > 0 ? el.selectionEnd < el.value.length : el.selectionStart > 0)
    );
  }
}

function choose(list: HTMLSelectElement, step: number): boolean {
  const index = list.selectedIndex + step;
  if (index >= 0 && index < list.options.length) {
    list.selectedIndex = index;
    list.dispatchEvent(new Event('input', { bubbles: true }));
    list.dispatchEvent(new Event('change', { bubbles: true }));
  }
  return true;
}
