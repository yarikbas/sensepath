import { DOCUMENT, DestroyRef, Injectable, effect, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { nameOf } from '../dictation/fields';
import { Narrator } from '../narrator/narrator';
import { NEWS_KEY } from '../news/news-key';
import { Back } from './back';
import { Control, Screen, isDial, isTextField, keyName, takesDigits } from './screen';

const BOXES = 'input[type=checkbox], input[type=radio]';
/** The place where the key is written: a box itself is too small for it. */
const FACE = 'mat-checkbox, mat-radio-button, mat-slide-toggle, label';
const MESSAGES = '[role=status], [role=alert]';
/** The message itself is said first. */
const TELL_MS = 150;
const ARROWS: Record<string, number> = { ArrowDown: 1, ArrowUp: -1 };

/** The way back at the top of the page, and the key that is written on it. */
const BACK = '.back';
const BACK_KEY = '`';

/**
 * The keys of a person to whom the site reads itself: Enter and digits press what is on the screen,
 * the arrows walk over it, the key to the left of 1 goes back. A screen reader has keys of its own,
 * so with one the site leaves the keyboard alone.
 */
@Injectable({ providedIn: 'root' })
export class PageKeys {
  private readonly narrator = inject(Narrator);
  private readonly i18n = inject(TranslocoService);
  private readonly screen = inject(Screen);
  private readonly back = inject(Back);
  private readonly document = inject(DOCUMENT);

  private listeners: AbortController | null = null;
  private readonly observer = new MutationObserver(() => this.mark());
  private marked: Element[] = [];
  /** The person is on the main button and has not gone there from another one. */
  private onMain: Element | null = null;
  private main: Element | undefined;
  private telling: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    effect(() => {
      this.stop();
      if (this.narrator.mode() === 'all') {
        this.start();
      }
    });
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  private start(): void {
    this.listeners = new AbortController();
    const { signal } = this.listeners;
    this.document.addEventListener('keydown', (e) => this.onKey(e), { signal });
    this.document.addEventListener('focusin', (e) => this.onFocus(e.target as Element), { signal });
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
    clearTimeout(this.telling);
    this.show([]);
    this.document.querySelector(BACK)?.removeAttribute('data-key');
  }

  /** Writes on every button the key that presses it. */
  private mark(): void {
    const back = this.document.querySelector(BACK);
    if (back?.getAttribute('data-key') !== BACK_KEY) {
      back?.setAttribute('data-key', BACK_KEY);
    }
    const keyed = this.screen.keyed();
    const here = this.document.activeElement ?? this.document.body;
    // While the person writes, a digit is only a digit.
    this.show(keyed, isTextField(here) ? 'Enter' : '1', takesDigits(here));
    const guide = this.screen.guide();
    if (guide) {
      this.offerGuide(guide, here);
      return;
    }
    // Another button has become the main one: Enter must press the one that is told and marked.
    const [main] = keyed;
    if (here === this.onMain && here !== main && keyed.includes(here as Control)) {
      // A command has changed the page: its answer comes first, the button after it.
      const isAnswer = this.narrator.isAnswering;
      if (isAnswer) this.narrator.handle(main);
      main.focus();
      if (isAnswer) {
        // After the message of the page about what has been done, if there is one.
        clearTimeout(this.telling);
        this.telling = setTimeout(
          () => void this.narrator.say(this.named(main), { wait: true }),
          TELL_MS,
        );
      }
    } else if (main !== this.main && here.matches(MESSAGES)) {
      clearTimeout(this.telling);
      this.telling = setTimeout(() => this.tellMain(), TELL_MS);
    }
    this.main = main;
  }

  /** The next step may become known while the page is being read: it waits for the end and cuts nothing. */
  private offerGuide(guide: Control, here: Element): void {
    this.main = guide;
    if (here === this.onMain && here !== guide) {
      this.narrator.handle(guide);
      guide.focus();
    }
    // Until the page has been read, its reading tells the step as well.
    const words = this.screen.isOpened ? this.screen.guideWords(true) : '';
    if (words) void this.narrator.sayParts([words], true);
  }

  private named(button: Element): string {
    return this.i18n.translate('narrator.namedButton', { name: nameOf(button) }) + '.';
  }

  /** The person is at the message about what has been done; the next step goes after it. */
  private tellMain(): void {
    const [main] = this.screen.keyed();
    if (main && this.document.activeElement?.matches(MESSAGES)) {
      void this.narrator.say(
        `${this.i18n.translate('keys.button', { key: keyName(0), name: nameOf(main) })}.`,
        { wait: true },
      );
    }
  }

  private onFocus(target: Element): void {
    this.onMain = target === this.enterTarget() ? target : null;
    this.mark();
  }

  /** What Enter presses. */
  private enterTarget(): Control | undefined {
    return this.screen.guide() ?? this.screen.keyed()[0];
  }

  private show(controls: Control[], first = '1', withAlt = false): void {
    const guide = controls.length > 0 ? this.screen.guide() : null;
    const faces = controls.map((el) => el.closest(FACE) ?? el);
    this.marked
      .filter((el) => el !== guide && !faces.includes(el))
      .forEach((el) => el.removeAttribute('data-key'));
    faces.forEach((el, i) => {
      const key = i === 0 ? first : withAlt ? `Alt+${keyName(i)}` : keyName(i);
      if (el.getAttribute('data-key') !== key) {
        el.setAttribute('data-key', key);
      }
    });
    if (guide && guide.getAttribute('data-key') !== 'Enter')
      guide.setAttribute('data-key', 'Enter');
    this.marked = guide ? [...faces, guide] : faces;
  }

  private onKey(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.metaKey || event.shiftKey) return;
    if (event.altKey) {
      this.onShortcut(event);
      return;
    }
    if (isBackKey(event)) {
      this.goBack(event);
      return;
    }
    if (!event.ctrlKey && (this.isHeld(event) || this.act(event.key))) {
      event.preventDefault();
    }
  }

  /** A digit alone goes into a field, so with Alt it presses the button, wherever the person is. */
  private onShortcut(event: KeyboardEvent): void {
    // Control with Alt is AltGr, which writes signs on many keyboards, and so does Alt with the number pad.
    if (event.ctrlKey || event.code.startsWith('Numpad')) return;
    // With Option an Apple keyboard gives another sign, so the key itself is read as well.
    const digit = /^(?:Digit)?([1-9])$/.exec(/^[1-9]$/.test(event.key) ? event.key : event.code);
    const control = digit && this.screen.keyed()[+digit[1] - 1];
    if (control) {
      event.preventDefault();
      if (!event.repeat) this.press(control);
    }
  }

  /** In a field the key writes its sign, so there it works together with Control. */
  private goBack(event: KeyboardEvent): void {
    if (!event.ctrlKey && isTextField(this.document.activeElement ?? this.document.body)) {
      return;
    }
    event.preventDefault();
    if (!event.repeat) {
      this.narrator.stop();
      this.back.go();
    }
  }

  /** A finger that stays on the key must not press the next screen as well. Text is written as usual. */
  private isHeld({ repeat, key }: KeyboardEvent): boolean {
    const isTyping = takesDigits(this.document.activeElement ?? this.document.body);
    return repeat && (key === 'Enter' || (!isTyping && /^[1-9]$/.test(key)));
  }

  /** Returns false for a key that has its usual meaning here. */
  private act(key: string): boolean {
    const focused = this.document.activeElement ?? this.document.body;
    const isTyping = isTextField(focused);
    if (key in ARROWS) {
      return !this.isInsideText(focused, ARROWS[key]) && this.walk(focused, ARROWS[key]);
    }
    switch (key) {
      case 'Enter':
        return this.enter(focused);
      case 'ArrowLeft':
      case 'ArrowRight':
        return (
          focused instanceof HTMLSelectElement && choose(focused, key === 'ArrowLeft' ? -1 : 1)
        );
    }
    if (key === NEWS_KEY && !isTyping) {
      return this.openNews();
    }
    const control =
      /^[1-9]$/.test(key) && !takesDigits(focused) ? this.screen.keyed()[+key - 1] : undefined;
    if (control) {
      this.press(control);
    }
    return control !== undefined;
  }

  private openNews(): boolean {
    const news = this.document.querySelector<HTMLElement>(`[data-key='${NEWS_KEY}']`);
    if (news) {
      this.press(news);
    }
    return news !== null;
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
    // In a long text a new line is Shift+Enter: the person has been told that Enter goes on.
    if (hasOwnEnter && !isDial(focused) && !(focused instanceof HTMLTextAreaElement)) {
      return false;
    }
    const main = this.enterTarget();
    if (main) {
      this.press(main);
    }
    return main !== undefined;
  }

  private press(control: Control): void {
    this.narrator.stop();
    if (isDial(control)) {
      control.focus();
      return;
    }
    // The next Enter is for the main button, so marking a box does not move the focus to it.
    if (!control.matches(BOXES)) {
      // The name alone confirms the key; what comes of it is told next.
      this.narrator.handle(control);
      control.focus();
      void this.narrator.say(nameOf(control));
    }
    control.click();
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

/** The same place on every layout: "ґ", "'" or "`". Keyboards of Apple may call it by another name. */
function isBackKey({ code }: KeyboardEvent): boolean {
  return (
    code === 'Backquote' || (code === 'IntlBackslash' && /mac/i.test(globalThis.navigator.platform))
  );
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
