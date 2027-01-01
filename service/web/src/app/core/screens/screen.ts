import { DOCUMENT, Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { isShown, isUnavailable, nameOf, workingArea } from '../dictation/fields';
import {
  Words,
  isPassword,
  labelled,
  sentence,
  valueOf,
  withoutDoubleMarks,
} from '../narrator/describe';
import { TOUCH_ONLY } from '../ui/touch';
import { Narrator, squeeze } from '../narrator/narrator';
import { piecesOf, textOf } from '../narrator/reading-order';

const CONTROLS = 'a[href], button, [role=button], input:not([type=hidden]), select, textarea';
/** A person who listens starts to write with a command, so the microphone and the eye in a field are not told. */
const IN_FIELD = 'app-dictate, app-show-password';
const ASIDE = `:is(${IN_FIELD}) *, [tabindex="-1"]`;
const TEXT =
  'textarea, input:not([type=checkbox], [type=radio], [type=range], [type=file], [type=button], [type=submit])';
/** The next step a page offers: told after everything else, and only Enter presses it. */
const GUIDE = '[data-guide]';
/** Left and right arrows change them, so Enter is free for the main button. */
const DIALS = 'select, input[type=range]';
const LIVE = '[role=alert], [role=status]';

const OPEN_PART = 'app-parts.open';
const QUESTIONS = 'app-parts.steps';

/** The content is on its place when nothing has moved for this long. */
const QUIET_MS = 150;
/** A page that never stops moving must not leave the person in silence. */
const PATIENCE_MS = 2000;
/** A slow server is waited for, so that the page is not read empty, but not for ever. */
const LOADING_MS = 15_000;

/** A longer list is not remembered by ear. */
const MOST_OPTIONS = 6;

/** The digits from one to nine. */
export const MOST_KEYS = 9;

export type Control = HTMLElement;

/**
 * The open screen as a person works with it: one main thing under 1 and Enter, a few others under other digits,
 * and the words that tell it. It looks at the page the way a screen reader does, so pages need no
 * code of their own.
 */
@Injectable({ providedIn: 'root' })
export class Screen {
  private readonly document = inject(DOCUMENT);
  private readonly i18n = inject(TranslocoService);
  private readonly narrator = inject(Narrator);

  private readonly isTouch = inject(TOUCH_ONLY);
  private waiting = 0;
  /** Introductions are told once in a visit: whoever comes back to a page knows them. */
  private readonly introduced = new Set<string>();

  /** Next steps the person has heard about. */
  private readonly told = new WeakSet<Element>();

  /** The title of the page that has been told to the person. */
  private opened: Element | null = null;

  private readonly words: Words = (key, params) => this.i18n.translate(`narrator.${key}`, params);

  /** Everything that can be used, in the order of the page. */
  controls(): Control[] {
    return [...workingArea(this.document).querySelectorAll<Control>(CONTROLS)].filter(
      (el) => !el.matches(ASIDE) && !isUnavailable(el) && isShown(el),
    );
  }

  /** What the keys press: the first is under 1 and Enter, the second under 2 and so on. */
  keyed(): Control[] {
    const all = this.numbered();
    const main =
      all.find((el) => el.hasAttribute('cdkFocusInitial')) ??
      all.find((el) => el.matches('.mat-mdc-unelevated-button')) ??
      all[0];
    return main ? [main, ...all.filter((el) => el !== main)].slice(0, MOST_KEYS) : [];
  }

  /** Everything that may have a digit. The next step has none, so it never moves the digits of the others,
   * and what is not told has none either. */
  private numbered(): Control[] {
    return this.controls().filter(
      (el) => !isTextField(el) && !el.closest(`${GUIDE}, [data-unsaid]`),
    );
  }

  /** The next step the page offers, if it does. */
  guide(): Control | null {
    return this.controls().find((el) => el.closest(GUIDE)) ?? null;
  }

  /** The open page has been told, so what appears on it now has to be told apart. */
  get isOpened(): boolean {
    return this.opened !== null && workingArea(this.document).contains(this.opened);
  }

  /** How to start the next step; empty when there is none or, with `once`, when it has been told. */
  guideWords(once = false): string {
    const guide = this.guide();
    if (!guide || (once && this.told.has(guide))) return '';
    this.told.add(guide);
    const key = `keys.guide${this.isTouch ? 'Touch' : ''}${this.narrator.isListening ? 'Voice' : ''}`;
    return this.i18n.translate(key, { name: nameOf(guide) });
  }

  /** Where the person starts: the field that is asked about, the next step or the main thing to press. */
  beginning(): Control | null {
    return this.asked() ?? this.guide() ?? this.keyed()[0] ?? null;
  }

  /** A list or a slider when the page begins with it, otherwise a field to write in. */
  private asked(): Control | undefined {
    const all = this.controls();
    return all[0] && isDial(all[0]) ? all[0] : all.find(isTextField);
  }

  /** A full description on request; with `from` only of what begins with this title. */
  read(
    explain: boolean,
    prompt = (field: Control) => this.prompt(field),
    from: Element | null = null,
  ): string {
    return sentence(...this.parts(explain, prompt, false, from));
  }

  /** On arrival, name the task and the field that already has focus before other options. */
  opening(explain: boolean, prompt = (field: Control) => this.prompt(field)): string[] {
    this.opened = workingArea(this.document).querySelector('h1');
    const parts = this.parts(explain, prompt, true).filter(Boolean);
    // A field can contain the page title in its label, e.g. "Spoken password, three words".
    if (parts[0] && parts[1]?.startsWith(`${parts[0]},`)) parts.shift();
    // An irreversible action and its consequences must be repeated together.
    if (this.controls().some((el) => el.hasAttribute('data-voice-confirm'))) {
      return [sentence(...parts)];
    }
    return parts.map((part) => sentence(part));
  }

  private parts(
    explain: boolean,
    prompt: (field: Control) => string,
    opening = false,
    from: Element | null = null,
  ): string[] {
    const area = workingArea(this.document);
    const keyed = this.keyed();
    const first = this.asked();
    const isBefore = (element: Element) =>
      from !== null &&
      (element.compareDocumentPosition(from) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    const asked = first && !isBefore(first) ? first : undefined;
    const lead: string[] = [];
    // Every button with the words that follow it; the words before the first one have no button.
    const groups: { key: number; said: string[] }[] = [{ key: -1, said: [] }];
    let said = groups[0].said;
    let actions = '';
    let name: Element | null = null;
    let isTitle = false;
    let actionsStarted = false;
    const isWriting = asked !== undefined && isTextField(asked);
    const question = asked ? prompt(asked) : '';
    let last: Element | null = null;
    for (const { element, control } of piecesOf(area, this.words)) {
      if (
        element === last ||
        isBefore(element) ||
        element.closest(GUIDE) ||
        element.closest(IN_FIELD) ||
        isLeftOut(element, explain, opening) ||
        (opening && element.closest('[data-on-request]')) ||
        (element.tagName === 'H1' && !opening && this.isKnown(element))
      ) {
        continue;
      }
      last = element;
      const isValue = name !== null && name === element.previousElementSibling;
      name = element.tagName === 'DT' ? element : null;
      if (opening && element.closest('.intro') && !this.introduce(textOf(element))) {
        continue;
      }
      // The name of the part goes before its question, unless the question begins with it.
      if (opening && asked && element.tagName === 'H2' && said.length === 0) {
        if (!isInside(textOf(element), question)) lead.push(this.text(element));
        continue;
      }
      if (opening && (element.tagName === 'H1' || element.matches('[role=alert]'))) {
        lead.push(this.text(element));
        continue;
      }
      const key = keyed.indexOf(element);
      // Enter in the field is the main button, and the words about the field say so.
      const isSubmit =
        key === 0 && asked && (isDial(asked) || element.closest('form')?.contains(asked));
      // The question over a field is the name of the field.
      const isQuestion = element.matches('.question') && isWriting;
      if (isSubmit || isQuestion || element === asked) {
        continue;
      }
      if (
        !opening &&
        !actionsStarted &&
        control &&
        !asked &&
        element.closest('app-parts, app-choices, app-configurations-page')
      ) {
        actionsStarted = true;
        actions = '\n\n' + this.i18n.translate('keys.actions');
      }
      if (control) {
        said = [];
        groups.push({ key, said });
      }
      if (!control) {
        // What stands above the field is told before the person is asked to fill it in.
        const isAbove =
          opening &&
          asked &&
          element.compareDocumentPosition(asked) & Node.DOCUMENT_POSITION_FOLLOWING &&
          groups.length === 1;
        const place = isAbove ? lead : said;
        if (isValue && place.length > 0) {
          place.push(labelled(place.pop()!, this.text(element)));
        } else {
          place.push(this.text(element));
        }
        if (groups.length === 1) isTitle = !isAbove && element.matches('h2, h3');
      } else if (this.isTouch && !isTextField(element)) {
        said.push(this.nameWithState(element));
      } else if (key >= 0) {
        said.push(this.keyWithName(element, key));
      } else if (isTextField(element)) {
        said.push(labelled(nameOf(element), valueOf(element, this.words)));
      }
    }
    const [intro, ...buttons] = groups;
    // A digit goes into the field, so Alt with a digit presses a button.
    const withAlt = asked && takesDigits(asked) && !this.isTouch;
    const others = buttons.filter(({ key, said }) => key > 0 && said.length > 0).length;
    if (actions) intro.said.push(actions);
    if (withAlt && others > 0) {
      const words = this.i18n.translate(others > 1 ? 'keys.withAlt' : 'keys.withAltOne');
      // The title of a list stays next to its buttons.
      intro.said.splice(isTitle ? -1 : intro.said.length, 0, words);
    }
    // The main button may be the last one on the page, but its digit is the first.
    const main = buttons.filter(({ key }) => key === 0);
    said = [intro, ...main, ...buttons.filter(({ key }) => key !== 0)].flatMap((g) => g.said);
    const rest = this.numbered().length - keyed.length;
    if (rest > 0 && !this.isTouch) {
      said.push(this.i18n.translate('keys.rest', { count: rest }));
    }
    const details = this.i18n.translate('keys.choiceDetails');
    if (area.querySelector('app-choices .intro') && (!opening || this.introduce(details))) {
      said.push(details);
    }
    const guide = this.guideWords();
    return opening ? [...lead, question, ...said, guide] : [...said, question, guide];
  }

  /** "Кнопка 2: «Ключі», позначено". */
  private keyWithName(element: Element, key: number): string {
    const name = nameOf(element);
    const button = this.i18n.translate('keys.button', { key: keyName(key), name });
    return [button, ...this.states(element, name)].join(', ');
  }

  /** True when it has not been told yet. */
  private introduce(text: string): boolean {
    const isNew = !this.introduced.has(text);
    this.introduced.add(text);
    return isNew;
  }

  /** What can be chosen in a list, or how far a slider goes. */
  private limits(dial: Control, value: string): string {
    if (dial instanceof HTMLSelectElement) {
      const names = [...dial.options].filter((o) => !o.disabled).map((o) => squeeze(o.text));
      if (names.length < 2) return '';
      // A long list is read when the person opens the field.
      const key = names.length > MOST_OPTIONS ? 'keys.manyOptions' : 'keys.options';
      return ` ${this.i18n.translate(key, { names: names.join(', '), count: names.length })}`;
    }
    const { min, max } = dial as HTMLInputElement;
    if (!min || !max) return '';
    const shown = (limit: string) =>
      Number(max) > 1 ? limit : `${Math.round(Number(limit) * 100)}`;
    const unit = value.endsWith('%') ? '%' : '';
    return ` ${this.i18n.translate('keys.limits', { min: shown(min), max: shown(max) + unit })}`;
  }

  /** The name of the field and what to do with it. */
  prompt(field: Control): string {
    if (isDial(field)) {
      const name = nameOf(field);
      const value = valueOf(field, this.words);
      const keyed = this.keyed();
      if (this.isTouch) {
        return name.includes(value) ? name : labelled(name, value);
      }
      const [main] = keyed;
      // One of several has a digit as the others do, or the digits would seem to skip one.
      const isOneOfMany = keyed.filter(isDial).length > 1 && keyed.includes(field);
      const key = isOneOfMany || name.includes(value) ? 'keys.changeNamed' : 'keys.change';
      const text = this.i18n.translate(this.narrator.isListening ? `${key}Voice` : key, {
        name: isOneOfMany ? this.keyWithName(field, keyed.indexOf(field)) : name,
        value,
        // "Гучність: 70%" is the volume.
        field: name.split(':')[0],
        main: nameOf(main),
        limits: this.limits(field, value),
      });
      return withoutDoubleMarks(text);
    }
    const value = (field as HTMLInputElement).value;
    if (this.isTouch) {
      return labelled(nameOf(field), valueOf(field, this.words));
    }
    return value && !isPassword(field)
      ? withoutDoubleMarks(this.i18n.translate('keys.filled', { name: nameOf(field), value }))
      : this.i18n.translate('keys.type', { name: nameOf(field) });
  }

  /** The name of what is on the screen: of the open part or of the whole page. */
  heading(): HTMLElement | null {
    const headings = workingArea(this.document).querySelectorAll<HTMLElement>('h1, h2');
    return [...headings].find((el) => isShown(el) && !isLeftOut(el, true)) ?? null;
  }

  /** True while the page is being drawn: what appears on it is told with the whole page. */
  isSettling(): boolean {
    return this.waiting > 0;
  }

  /** Resolves when the page has drawn itself. */
  settled(): Promise<void> {
    this.waiting++;
    return new Promise((resolve) => {
      const done = () => {
        this.waiting--;
        observer.disconnect();
        clearTimeout(quiet);
        clearTimeout(patience);
        clearTimeout(limit);
        resolve();
      };
      const ready = () => {
        if (!this.document.querySelector('main [data-loading]')) done();
      };
      let quiet = setTimeout(ready, QUIET_MS);
      const patience = setTimeout(ready, PATIENCE_MS);
      const limit = setTimeout(done, LOADING_MS);
      const observer = new MutationObserver(() => {
        clearTimeout(quiet);
        quiet = setTimeout(ready, QUIET_MS);
      });
      observer.observe(this.document.body, {
        subtree: true,
        childList: true,
        characterData: true,
        attributeFilter: ['hidden'],
      });
    });
  }

  /** The person has just pressed the button with this name, or the form asks about something else. */
  private isKnown(title: Element): boolean {
    return (
      workingArea(this.document).querySelector(QUESTIONS) !== null ||
      this.narrator.wasLast(textOf(title))
    );
  }

  private text(element: Element): string {
    const text = textOf(element);
    if (element.closest(LIVE)) {
      this.narrator.willBeAnnounced(textOf(element.closest(LIVE)!));
    }
    return text;
  }

  private nameWithState(element: Element): string {
    const label = nameOf(element);
    const name =
      element.matches('app-parts a, app-parts button, app-configurations-page a') && label
        ? this.words('namedButton', { name: label })
        : label;
    return [name, ...this.states(element, name)].join(', ');
  }

  private states(element: Element, name: string): string[] {
    const state = valueOf(element, this.words);
    const parts = [
      name.includes(state) ? '' : state,
      element.getAttribute('aria-pressed') === 'true' ? this.words('pressed') : '',
      element.getAttribute('aria-current') ? this.words('currentPage') : '',
    ];
    return parts.filter(Boolean);
  }
}

/** "Додати річ" has no word that "Яку річ додати" does not have. */
function isInside(title: string, question: string): boolean {
  const words = (text: string) => text.toLocaleLowerCase().match(/[\p{L}\p{N}'’]+/gu) ?? [];
  const asked = new Set(words(question));
  return words(title).every((word) => asked.has(word));
}

export function isTextField(el: Element): boolean {
  return el.matches(TEXT);
}

/** A spoken password contains three words. Digits can select its actions even in the field. */
export function takesDigits(el: Element): boolean {
  return isTextField(el) && !el.hasAttribute('data-words-only');
}

export function isDial(el: Element): boolean {
  return el.matches(DIALS);
}

/** "1", "2", "3"… Enter presses the first one as well. */
export function keyName(index: number): string {
  return `${index + 1}`;
}

/** With a part open, the name of the page is only a small line above it. */
function isLeftOut(element: Element, explain: boolean, opening = false): boolean {
  return (
    element.closest('app-choices .intro') !== null ||
    (!explain && element.closest('.intro') !== null) ||
    (!opening &&
      element.tagName === 'H1' &&
      element.closest('main')?.querySelector(OPEN_PART) != null)
  );
}
