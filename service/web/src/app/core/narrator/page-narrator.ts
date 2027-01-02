import { DOCUMENT, Injectable, effect, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { Subscription, filter } from 'rxjs';
import {
  Words,
  describe,
  describeGroup,
  groupsOf,
  openState,
  sentence,
  signNames,
  valueOf,
  isPassword,
} from './describe';
import { nameOf } from '../dictation/fields';
import { Screen, isTextField } from '../screens/screen';
import { screenOf } from '../site-map/site-map';
import { NarrationMode, Narrator } from './narrator';
import { piecesOf, textOf } from './reading-order';

/** Lets the page redraw itself and joins what happens at once. */
const SETTLE_MS = 60;

const LIVE = '[role=alert], [role=status], [aria-live=polite], [aria-live=assertive]';
const APPEARING = '[role=alert], [role=status]';
const BOXES = 'input[type=checkbox], input[type=radio]';
const DIALOGS = '[role=dialog], [role=alertdialog]';

/**
 * Says what {@link Narrator.mode} asks for. Reading aloud is the whole interface: every control that gets the focus,
 * every change of a value, every message, and with Alt+arrows all the text of the page.
 * It looks at the page the way a screen reader does, so pages need no code of their own.
 */
@Injectable({ providedIn: 'root' })
export class PageNarrator {
  private readonly narrator = inject(Narrator);
  private readonly i18n = inject(TranslocoService);
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly screen = inject(Screen);

  private readonly observer = new MutationObserver((changes) => this.onMutations(changes));
  private listeners: AbortController | null = null;
  private navigation: Subscription | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  private focused: Element | null = null;
  private changed: Element | null = null;
  /** The control under the person's focus has opened or closed what it holds. */
  private toggled: Element | null = null;
  private readonly messages = new Set<Element>();
  private groups: Element[] = [];
  /** Where reading with Alt+arrows is now. */
  private place: { element: Element; text: string; nth: number } | null = null;
  private urgentBefore = 0;
  /** The first key press lets the site speak, and the assistant greets the person then. */
  private greeting = false;
  private polite = false;
  /** Messages that are being said or wait for it: the next one does not cut them. */
  private telling = 0;
  private movingTo: Element | null = null;
  private beforeBlur: Element | null = null;

  private readonly words: Words = (key, params) => this.i18n.translate(`narrator.${key}`, params);

  constructor() {
    effect(() => {
      const mode = this.narrator.mode();
      this.stop();
      if (mode !== 'off') {
        this.start(mode);
      }
    });
  }

  private start(mode: NarrationMode): void {
    this.listeners = new AbortController();
    const { signal } = this.listeners;
    const listen = <K extends keyof DocumentEventMap>(
      type: K,
      handler: (e: DocumentEventMap[K]) => void,
    ) => this.document.addEventListener(type, handler, { signal, capture: true });

    this.document.defaultView?.addEventListener(
      'blur',
      () => {
        this.beforeBlur = this.document.activeElement;
        this.clearPending();
      },
      { signal },
    );
    listen('focusin', (e) => this.onFocus(e.target as Element));
    listen('submit', (e) => {
      // A second failed submission can leave the same alert in the DOM, with no mutation.
      const field = this.document.activeElement?.closest('mat-form-field');
      const error = field?.querySelector('[role=alert]');
      if (error && e.target instanceof HTMLFormElement && e.target.contains(error)) {
        this.addMessage(error);
        this.settle();
      }
    });
    if (mode === 'all') {
      listen('input', (e) => this.onInput(e as InputEvent));
      listen('keydown', (e) => this.onKey(e));
      listen('keyup', (e) => this.onCaret(e));
    }
    this.observer.observe(this.document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributeFilter: ['aria-expanded', 'open'],
    });
    // The first page opens as usual, with its menu ahead; only later ones start from their content.
    let path = this.router.navigated ? this.path() : null;
    this.navigation = this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe(() => {
        if (path !== null && this.path() !== path) {
          this.startPage();
        }
        path = this.path();
      });
    this.greeting =
      mode === 'all' &&
      !(this.document.defaultView?.navigator.userActivation?.hasBeenActive ?? true);
  }

  private stop(): void {
    this.listeners?.abort();
    this.listeners = null;
    this.navigation?.unsubscribe();
    this.observer.disconnect();
    this.clearPending();
    this.beforeBlur = this.place = null;
    this.groups = [];
  }

  /** The next Tab and the next Alt+arrow continue from the content of the new page, not from the menu. */
  private startPage(): void {
    this.place = null;
    this.document.getElementById('main-content')?.focus();
  }

  private onFocus(element: Element): void {
    const restored = element === this.beforeBlur;
    this.beforeBlur = null;
    if (restored) return;
    if (element === this.movingTo || element.id === 'main-content') {
      return;
    }
    this.place = { element, text: '', nth: 0 };
    // Without reading aloud only the focus moved by a voice command is told.
    if (this.narrator.isHandled(element) || !(this.narrator.on() || this.narrator.isAnswering)) {
      return;
    }
    // A page that is being drawn is told whole in a moment, and its title with it.
    if (element.matches('main :is(h1, h2)') && this.screen.isSettling()) {
      return;
    }
    if (!this.greeting && !this.polite) this.narrator.interrupt();
    this.focused = element;
    this.urgentBefore = this.narrator.urgentCount;
    this.changed = null;
    this.settle();
  }

  private onInput(event: InputEvent): void {
    const el = event.target as Element;
    if (this.narrator.isHandled(el)) {
      return;
    }
    const typing =
      el instanceof HTMLTextAreaElement ||
      (el instanceof HTMLInputElement && !['checkbox', 'radio', 'range'].includes(el.type));
    if (typing && event.inputType?.startsWith('delete')) {
      void this.narrator.say(this.words('deleted'));
    } else if (el.matches('input[type=email]')) {
      this.clearPending();
      this.narrator.stop();
    } else if (typing && event.data) {
      // The person knows what they type; the arrows and "spell" check it letter by letter.
      this.focused = this.changed = null;
      this.narrator.stop();
    } else {
      this.changed = el;
      this.settle();
    }
  }

  /** The letter to which the arrows have led in a text; the browser keeps it to itself in an address. */
  private onCaret({ key, target }: KeyboardEvent): void {
    if (
      !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key) ||
      !isTextField(target as Element)
    ) {
      return;
    }
    const { value, selectionStart, type } = target as HTMLInputElement;
    const letter =
      selectionStart === null || isPassword(target as Element) ? '' : value[selectionStart];
    if (letter && type !== 'email') {
      const names = signNames(this.i18n.translateObject('narrator.characters'));
      void this.narrator.say(names.get(letter) ?? letter);
    }
  }

  private onKey(event: KeyboardEvent): void {
    if (
      event.target instanceof HTMLInputElement &&
      event.target.type === 'email' &&
      (event.key.length === 1 || event.key === 'Backspace' || event.key === 'Delete')
    ) {
      this.clearPending();
      this.narrator.stop();
    }
    if (this.greeting) {
      this.greeting = false;
      // The first Tab moves the focus as well: the greeting must not be cut by it.
      this.settle(true);
    }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      this.move(step);
    }
  }

  private clearPending(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.focused = this.changed = this.toggled = null;
    this.messages.clear();
    this.polite = false;
  }

  private onMutations(changes: MutationRecord[]): void {
    for (const change of changes) {
      const target = change.target instanceof Element ? change.target : change.target.parentElement;
      if (change.type === 'attributes') {
        this.onToggle(target!, change.attributeName!);
        continue;
      }
      this.addMessage(target?.closest(LIVE));
      for (const node of change.addedNodes) {
        if (node instanceof Element) {
          if (node.matches(APPEARING)) {
            this.addMessage(node);
          }
          node.querySelectorAll(APPEARING).forEach((m) => this.addMessage(m));
        }
      }
    }
    if (this.messages.size > 0) {
      this.settle();
    }
  }

  private onToggle(element: Element, attribute: string): void {
    const control = attribute === 'open' ? element.querySelector(':scope > summary') : element;
    if (control && control === this.document.activeElement) {
      this.toggled = control;
      this.settle();
    }
  }

  private addMessage(message: Element | null | undefined): void {
    if (message && !(this.screen.isSettling() && message.closest('main'))) {
      this.messages.add(message);
    }
  }

  private settle(polite = false): void {
    this.polite ||= polite;
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      this.flush();
    }, SETTLE_MS);
  }

  /** What the button has opened, when it tells where that is: it appears below, in silence. */
  private openedBy(button: Element): string {
    const id = button.getAttribute('aria-controls');
    const opened = button.getAttribute('aria-expanded') === 'true' && id;
    const list = opened && this.narrator.mode() === 'all' && this.document.getElementById(id);
    return list ? [...list.children].map((line) => textOf(line)).join(', ') : '';
  }

  private flush(): void {
    const { focused, changed, toggled, polite } = this;
    this.focused = this.changed = this.toggled = null;
    this.polite = false;
    const messages = [...this.messages].filter(
      (m) => m.isConnected && !m.closest('[aria-hidden=true]'),
    );
    this.messages.clear();
    const alerts = messages.filter((m) => m.matches('[role=alert], [aria-live=assertive]'));
    // Material wraps a field error in an aria-live region. Read the innermost alert only.
    const statuses = messages.filter((m) => !alerts.some((alert) => m.contains(alert)));
    let focusText = '';
    let wait = polite || this.narrator.urgentCount !== this.urgentBefore;

    if (focused?.isConnected) {
      const dialog = focused.closest(DIALOGS);
      const isNewDialog = dialog !== null && !this.groups.includes(dialog);
      const entered = this.enter(focused);
      // A dialog is told whole, with the keys of its answers.
      // The focus on a title means that a pressed button has changed what is below it.
      const isTitle = focused.matches('h1, h2') && this.narrator.mode() === 'all';
      focusText =
        isNewDialog || isTitle
          ? this.screen.read(isNewDialog, undefined, isNewDialog ? null : focused)
          : this.focusDescription(focused, entered);
    } else if (changed?.isConnected) {
      // A box marked with its digit is not where the person is, so it is named as well.
      const isElsewhere = changed.matches(BOXES) && changed !== this.document.activeElement;
      focusText = (isElsewhere ? describe : valueOf)(changed, this.words);
    } else if (toggled?.isConnected) {
      focusText = sentence(openState(toggled, this.words), this.openedBy(toggled));
    }

    // An error explains why an action failed. The focus tells the person where to fix it.
    for (const message of alerts) {
      const text = textOf(message);
      if (text && !this.isKnown(message, text, focusText)) {
        this.narrator.rememberError(message, text);
        this.tellMessage(text, (!!focusText && wait) || this.telling > 0, message);
        wait = true;
        const field = message.closest('mat-form-field');
        if (
          !focusText &&
          field?.contains(this.document.activeElement) &&
          !message.hasAttribute('data-field-action')
        ) {
          focusText = nameOf(this.document.activeElement!);
        }
      }
    }
    if (focusText) void this.narrator.say(focusText, { wait });
    for (const message of statuses) {
      const text = textOf(message);
      if (text && !this.isKnown(message, text, focusText)) {
        this.tellMessage(text, true, message);
      }
    }
  }

  private tellMessage(text: string, wait: boolean, key: Element): void {
    this.telling++;
    void this.narrator.say(text, { wait, key }).then(() => this.telling--);
  }

  private focusDescription(element: Element, entered: string): string {
    if (element.matches('[data-thing-search]')) {
      const hint = this.narrator.isListening ? 'searchVoice' : 'searchKeys';
      return sentence(nameOf(element), this.words(hint));
    }
    return sentence(entered, describe(element, this.words));
  }

  /** Errors of fields are said with their field; the answer to a voice command has been said already. */
  private isKnown(message: Element, text: string, focusText: string): boolean {
    const field = message.closest('mat-form-field');
    if (focusText.includes(text) || (field && !field.contains(this.document.activeElement))) {
      return true;
    }
    return this.narrator.wasSaid(text);
  }

  /** The names of the groups the person has just come into. */
  private enter(element: Element): string {
    const before = this.groups;
    this.groups = groupsOf(element);
    return sentence(...this.groups.filter((g) => !before.includes(g)).map(describeGroup));
  }

  private move(step: number): void {
    const dialogs = this.document.querySelectorAll(DIALOGS);
    const root = dialogs[dialogs.length - 1] ?? this.document.body;
    const pieces = piecesOf(root, this.words);
    const index = this.nextIndex(pieces, step);
    const piece = pieces[index];
    if (!piece) {
      void this.narrator.say(this.words(step > 0 ? 'end' : 'start'));
      return;
    }
    const entered = this.enter(piece.element);
    // Links split a paragraph into pieces, and two of them may read the same.
    const nth = pieces.slice(0, index).filter((p) => isSamePiece(p, piece)).length;
    this.place = { element: piece.element, text: piece.text, nth };
    this.focusQuietly(piece.element);
    void this.narrator.say(sentence(entered, piece.text));
  }

  private nextIndex(pieces: { element: Element; text: string }[], step: number): number {
    const place = this.place;
    if (!place?.element.isConnected) {
      const main = this.document.getElementById('main-content');
      return pieces.findIndex((p) => !main || main.contains(p.element));
    }
    const same = pieces.filter((p) => isSamePiece(p, place))[place.nth];
    if (same) {
      return pieces.indexOf(same) + step;
    }
    // The place is not a piece itself (or its text has changed): take the closest one.
    const isAfter = (p: { element: Element }) =>
      place.element === p.element ||
      (place.element.compareDocumentPosition(p.element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    const after = pieces.findIndex(isAfter);
    return step > 0 ? after : (after < 0 ? pieces.length : after) - 1;
  }

  /** The focus follows the reading, so that Enter and Tab work from here; plain text gets it for a while. */
  private focusQuietly(element: HTMLElement): void {
    this.movingTo = element;
    if (element.tabIndex < 0 && !element.hasAttribute('tabindex')) {
      element.tabIndex = -1;
      element.addEventListener('blur', () => element.removeAttribute('tabindex'), { once: true });
    }
    element.focus();
    this.movingTo = null;
  }

  private path(): string {
    return screenOf(this.router.url);
  }
}

interface Spot {
  element: Element;
  text: string;
}

/** An empty text means the whole element: it got the focus and was not read by pieces. */
function isSamePiece(piece: Spot, place: Spot): boolean {
  return piece.element === place.element && (!place.text || piece.text === place.text);
}
