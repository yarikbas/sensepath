import { Location } from '@angular/common';
import { DOCUMENT, Injectable, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { signNames } from '../narrator/describe';
import { Narrator } from '../narrator/narrator';
import { normalizeTranscript } from '../voice/voice-command-matcher';
import {
  Button,
  Field,
  TextField,
  buttonsOf,
  fieldsOf,
  isUnavailable,
  nameOf,
  workingArea,
} from './fields';
import { findNames } from './find-name';
import { soundsLike } from './sounds-like';
import { addText, spokenEmail, spokenNumber } from './spoken-text';

type Command = 'form' | 'field' | 'press' | 'choose' | 'clear' | 'here' | 'where' | 'back';
type FieldCommand =
  'next' | 'previous' | 'erase' | 'undo' | 'read' | 'spell' | 'done' | 'yes' | 'no';

interface Choice {
  name: string;
  element: Element;
  take: () => string;
}

/** Buttons that pay, publish or send, and ask nothing themselves. */
const FINAL = '[data-voice-confirm]';
/** The button that only opens the next question of a form. */
const NEXT = '[data-next]';
/** More names than this are not remembered by ear. */
const MOST_CHOICES = 9;
/** Commands that may be guessed from a similar phrase: a wrong guess changes nothing on the page. */
const GUESSED: readonly Command[] = ['form', 'here', 'where'];

/**
 * Lets a person fill in any field and press any button of the open page by voice. It finds them by
 * the same names a screen reader says, so pages need no code of their own.
 */
@Injectable({ providedIn: 'root' })
export class PageVoice {
  private readonly i18n = inject(TranslocoService);
  private readonly document = inject(DOCUMENT);
  private readonly narrator = inject(Narrator);
  private readonly location = inject(Location);

  private readonly current = signal<Field | null>(null);
  /** The text of the field before every phrase, for "remove the last one". */
  private history: string[] = [];
  private hinted = false;
  /** What a phrase may have meant; the person picks one by its number. */
  private choices: Choice[] = [];

  /** The element that takes the dictation now. */
  readonly field = signal<HTMLElement | null>(null);

  /** The person has been asked something and has not answered yet. */
  get waiting(): boolean {
    return this.choices.length > 0;
  }

  /** The words belong to the open field. A text takes everything except a button of the page. */
  takes(transcript: string): boolean {
    this.follow();
    const field = this.current();
    if (!field) {
      return false;
    }
    const said = normalizeTranscript(transcript);
    if (this.fieldCommand(said)) {
      return true;
    }
    switch (field.kind) {
      case 'text':
      case 'email':
        return !this.isButton(said);
      case 'number':
        return this.isNumberFor(field, said);
      case 'list':
      case 'choices':
        return findNames(said, this.optionsOf(field)).length > 0;
      case 'password':
      case 'check':
        return false;
    }
  }

  /** "Can you fill in the form" asks to do it, not how it is done. */
  isRequest(said: string): boolean {
    const asked = this.withoutPoliteness(said);
    const phrases = Object.values(this.map<string[]>('commands')).flat();
    return asked !== said && phrases.includes(asked);
  }

  /** Returns what to answer, or null when the phrase is not about the open page. */
  handle(transcript: string): string | null {
    const answer = this.answer(transcript);
    if (answer !== null) {
      return answer;
    }
    const said = normalizeTranscript(transcript);
    if (this.takes(transcript)) {
      return this.inField(this.current()!, transcript, said);
    }
    return this.command(this.withoutPoliteness(said));
  }

  /** Asks about commands of the whole site; `take` runs one and returns what is left to say. */
  offer(commands: readonly { name: string; take: () => string }[]): void {
    this.end();
    this.choices = commands.map((command) => ({ ...command, element: this.document.body }));
  }

  /** The names of the choices with their numbers. */
  numbered(): string {
    return this.choices
      .map(({ name }, i) => this.t('numbered', { number: i + 1, name }))
      .join(', ');
  }

  /** Drops the question that waits for an answer. */
  forget(): void {
    this.choices = [];
  }

  /**
   * The answer to a question of the page: one of several by its number, the only one by a plain yes.
   * Any other phrase drops the question and is left to others.
   */
  answer(transcript: string): string | null {
    const choices = this.choices;
    this.forget();
    const said = normalizeTranscript(transcript);
    const number =
      choices.length > 1
        ? spokenNumber(said, this.map<number>('numbers'))
        : (this.i18n.translateObject('voice.yesPhrases') as string[]).includes(said)
          ? 1
          : null;
    const choice = number === null ? undefined : choices[number - 1];
    // The page may have changed since the question.
    return choice?.element.isConnected ? choice.take() : null;
  }

  /**
   * Nobody else has understood the phrase: it may be a command heard not quite right. Otherwise the
   * open field explains what it waits for.
   */
  insist(transcript: string): string | null {
    this.follow();
    const guessed = this.guess(this.withoutPoliteness(normalizeTranscript(transcript)));
    if (guessed !== null) {
      return guessed;
    }
    const field = this.current();
    return field && this.inField(field, transcript, normalizeTranscript(transcript));
  }

  /** Starts dictation into one text field. */
  begin(element: TextField): string {
    this.forget();
    const field = this.fields().find((f) => f.elements.includes(element));
    return field ? this.open(field) : this.t('noFields');
  }

  end(): void {
    this.forget();
    this.current.set(null);
    this.field.set(null);
    this.history = [];
  }

  private command(said: string): string | null {
    const phrases = this.i18n.translateObject('dictation.commands') as Record<Command, string[]>;
    const found = (Object.entries(phrases) as [Command, string[]][])
      .flatMap(([command, list]) => list.map((phrase) => ({ command, phrase })))
      .sort((a, b) => b.phrase.length - a.phrase.length)
      .find(({ phrase }) => said === phrase || said.startsWith(`${phrase} `));
    if (!found) {
      return null;
    }
    return this.run(found.command, said.slice(found.phrase.length).trim());
  }

  private run(command: Command, rest: string): string | null {
    switch (command) {
      case 'form':
        return this.openForm();
      case 'field':
        return this.openNamed(rest);
      case 'press':
        return this.pressNamed(rest);
      case 'choose':
        return this.mark(rest, true);
      case 'clear':
        return this.mark(rest, false);
      case 'here':
        return rest ? null : this.whatIsHere();
      case 'where':
        return rest ? null : this.t('here', { page: this.document.title });
      case 'back':
        this.location.back();
        return '';
    }
  }

  /** "Feel in the form" is "fill in the form", and "filled email" is "field email" where there is one. */
  private guess(said: string): string | null {
    const phrases = this.map<string[]>('commands');
    const command = GUESSED.find((c) => phrases[c].some((phrase) => soundsLike(said, phrase)));
    if (command) {
      return this.run(command, '');
    }
    const fields = this.fields();
    const names = fields.map((f) => f.name);
    for (const word of this.i18n.translateObject('dictation.heardAsField') as string[]) {
      const [index] = said.startsWith(`${word} `) ? findNames(said.slice(word.length), names) : [];
      if (index !== undefined) {
        return this.open(fields[index]);
      }
    }
    return null;
  }

  /** "Can you please fill in the form" without the first three and the last "please". */
  private withoutPoliteness(said: string): string {
    const polite = this.i18n.translateObject('dictation.politeWords') as string[];
    // Fewer than at the beginning: "press ok" is about a button.
    const endings = this.i18n.translateObject('dictation.politeEndings') as string[];
    let rest = said;
    for (let before = ''; before !== rest;) {
      before = rest;
      for (const words of polite) {
        rest = rest.startsWith(`${words} `) ? rest.slice(words.length + 1) : rest;
      }
      for (const words of endings) {
        rest = rest.endsWith(` ${words}`) ? rest.slice(0, -words.length - 1) : rest;
      }
    }
    return rest;
  }

  private openForm(): string {
    const first = this.fields()[0];
    return first ? this.open(first) : this.t('noFields');
  }

  private openNamed(said: string): string {
    const fields = this.fields();
    if (fields.length === 0) {
      return this.t('noFields');
    }
    const names = fields.map((f) => f.name);
    const [index] = findNames(said, names);
    return index === undefined
      ? this.t('noField', { said, names: names.join(', ') })
      : this.open(fields[index]);
  }

  private open(field: Field): string {
    this.current.set(field);
    this.history = [];
    const [element] = field.elements;
    this.field.set(element);
    this.focus(element);
    const prompt = this.prompt(field);
    if (this.hinted) {
      return prompt;
    }
    this.hinted = true;
    return `${prompt} ${this.t('hint')}`;
  }

  private prompt(field: Field): string {
    const { kind, name } = field;
    const value = this.valueOf(field);
    switch (kind) {
      case 'text':
      case 'email':
        return value ? this.t('textFilled', { name, value }) : this.t('text', { name });
      case 'number':
        return name.includes(value) && value
          ? this.t('numberNamed', { name })
          : this.t('number', { name, value: value || this.t('empty') });
      case 'password':
        return this.t('password', { name });
      case 'list':
      case 'choices':
        return this.t('list', {
          name,
          value: value || this.t('nothing'),
          options: this.optionsOf(field).join(', '),
        });
      case 'check':
        return this.t('check', { name, value });
    }
  }

  private inField(field: Field, transcript: string, said: string): string {
    const command = this.fieldCommand(said);
    const isYesOrNo = command === 'yes' || command === 'no';
    if (field.kind === 'check' && isYesOrNo) {
      return this.set(field.elements[0] as HTMLInputElement, command === 'yes', field.name);
    }
    switch (command) {
      case 'next':
        return this.step(1);
      case 'previous':
        return this.step(-1);
      case 'done':
        this.end();
        return this.t('done');
      case 'read':
        return field.kind === 'password'
          ? this.prompt(field)
          : `${field.name}: ${this.valueOf(field) || this.t('empty')}`;
      case 'spell':
        return field.kind === 'password' ? this.prompt(field) : this.spell(this.valueOf(field));
      case 'erase':
        if (field.kind === 'text' || field.kind === 'email') {
          this.write(field, '');
          return this.t('erased');
        }
        break;
      case 'undo':
        if (this.history.length > 0) {
          this.type(field.elements[0] as TextField, this.history.pop()!);
          return this.t('written', { value: this.valueOf(field) || this.t('empty') });
        }
        break;
    }
    return this.dictate(field, transcript, said);
  }

  private fieldCommand(said: string): FieldCommand | undefined {
    const phrases = this.map<string[]>('inField') as Record<FieldCommand, string[]>;
    return (Object.keys(phrases) as FieldCommand[]).find((c) => phrases[c].includes(said));
  }

  /** "Натисни зберегти" with the full name of a button that is on the page. */
  private isButton(transcript: string): boolean {
    const said = this.withoutPoliteness(transcript);
    const names = buttonsOf(this.document, 'area').map((b) => normalizeTranscript(b.name));
    return this.map<string[]>('commands')['press'].some((phrase) =>
      names.some((name) => said === `${phrase} ${name}`),
    );
  }

  /** A number alone or with the name of the field: "поріг 70" is not about the volume. */
  private isNumberFor(field: Field, said: string): boolean {
    const numbers = this.map<number>('numbers');
    const name = normalizeTranscript(field.name).split(' ');
    const isNumber = (word: string) => /\d/.test(word) || word in numbers;
    const words = said.split(' ');
    return words.some(isNumber) && words.every((w) => isNumber(w) || name.includes(w));
  }

  private dictate(field: Field, transcript: string, said: string): string {
    const before = this.valueOf(field);
    const [element] = field.elements;
    switch (field.kind) {
      case 'password':
        return this.prompt(field);
      case 'check':
        return this.t('noAnswer');
      case 'list': {
        const list = element as HTMLSelectElement;
        const [index] = findNames(said, this.optionsOf(field));
        if (index === undefined) {
          return this.noOption(field, said);
        }
        list.selectedIndex = index;
        this.tell(list, 'change');
        return this.t('chosen', { value: this.valueOf(field) });
      }
      case 'choices': {
        const options = this.optionsOf(field);
        const [index] = findNames(said, options);
        return index === undefined
          ? this.noOption(field, said)
          : this.set(field.elements[index] as HTMLInputElement, true, options[index]);
      }
      case 'number': {
        const number = spokenNumber(transcript, this.map('numbers'));
        return number === null ? this.t('noNumber') : this.write(field, `${number}`);
      }
      case 'email': {
        const part = spokenEmail(transcript, this.map('email'), this.i18n.translateObject('latin'));
        if (!part) {
          return this.t('noAddress');
        }
        // Said again from the beginning rather than continued.
        const again = part.includes('@') && before.includes('@');
        return this.write(field, again ? part : before + part);
      }
      case 'text':
        return this.write(
          field,
          addText(before, transcript, this.map('marks'), element instanceof HTMLTextAreaElement),
        );
    }
  }

  private write(field: Field, value: string): string {
    const element = field.elements[0] as TextField;
    this.history.push(element.value);
    const max = element.maxLength;
    const fits = max < 0 || value.length <= max;
    this.type(element, fits ? value : value.slice(0, max));
    const written = { value: element.value };
    return fits ? this.t('written', written) : this.t('tooLong', { ...written, max });
  }

  private type(element: TextField, value: string): void {
    // A slider keeps the number inside its limits by itself, a number field does not.
    element.value = value;
    if (element instanceof HTMLInputElement && element.validity?.rangeOverflow) {
      element.value = element.max;
    } else if (element instanceof HTMLInputElement && element.validity?.rangeUnderflow) {
      element.value = element.min;
    }
    this.tell(element, 'input');
    this.tell(element, 'change');
  }

  private step(by: number): string {
    const fields = this.fields();
    const now = this.current()!.elements[0];
    const index = fields.findIndex((f) => f.elements.includes(now));
    const next = fields[index + by];
    if (next) {
      return this.open(next);
    }
    if (by < 0) {
      return this.prompt(this.current()!);
    }
    this.end();
    const submit = now.form?.querySelector<HTMLElement>('button[type=submit], [type=submit]');
    if (!submit) {
      return this.t('last');
    }
    if (submit.matches(NEXT)) {
      // Another question of the same form comes after this one; it asks for itself.
      submit.click();
      return '';
    }
    this.focus(submit);
    return this.t('lastButton', { button: nameOf(submit) });
  }

  /** "Познач ключі" works without opening the field first. */
  private mark(said: string, on: boolean): string {
    const options = this.fields()
      .filter((f) => f.kind === 'choices' || f.kind === 'check')
      .flatMap((f) => f.elements as HTMLInputElement[]);
    if (options.length === 0) {
      return this.t('noOptions');
    }
    const names = options.map(nameOf);
    const found = findNames(said, names).map((i) => ({
      name: names[i],
      element: options[i],
      take: () => this.set(options[i], on, names[i]),
    }));
    if (found.length === 0) {
      return this.t('noOption', { said, options: names.join(', ') });
    }
    return found.length === 1 ? found[0].take() : this.ask(found);
  }

  private set(input: HTMLInputElement, on: boolean, value: string): string {
    if (input.checked !== on) {
      this.narrator.handle(input);
      input.click();
    }
    return this.t(input.checked ? 'chosen' : 'unchosen', { value });
  }

  private pressNamed(said: string): string {
    const find = (buttons: Button[]) =>
      findNames(
        said,
        buttons.map((b) => b.name),
      ).map((i) => buttons[i]);
    const inside = find(buttonsOf(this.document, 'area'));
    const found = inside.length > 0 ? inside : find(buttonsOf(this.document, 'rest'));
    if (found.length === 0) {
      return this.t('noButton', { said });
    }
    const choices = found.map((button) => ({
      name: button.name,
      element: button.element,
      take: () => (button.element.matches(FINAL) ? this.makeSure(button) : this.press(button)),
    }));
    if (choices.length > 1) {
      return this.ask(choices);
    }
    const [{ element, name }] = found;
    // A link only opens a page. A button may delete or send, so half of its name is not enough.
    const whole = element.matches(`a:not([role=button]), ${FINAL}`) || isWhole(said, name);
    if (whole) {
      return choices[0].take();
    }
    this.end();
    this.choices = choices;
    return this.t('confirm', { name });
  }

  /** Even the full name may have been misheard, and what this button does cannot be taken back. */
  private makeSure(button: Button): string {
    if (isUnavailable(button.element)) {
      return this.t('unavailable', { name: button.name });
    }
    this.end();
    this.choices = [{ ...button, take: () => this.press(button) }];
    return this.t('sure', { name: button.name });
  }

  private ask(found: Choice[]): string {
    // The number is the answer now, not a text for the open field.
    this.end();
    this.choices = found.slice(0, MOST_CHOICES);
    return this.t('several', { names: this.numbered() });
  }

  private press({ element, name }: Button): string {
    if (isUnavailable(element)) {
      return this.t('unavailable', { name });
    }
    this.end();
    // A browser opens the choice of files only after a key or a click of the person.
    let needsKey = false;
    const onFile = (event: Event) => {
      if ((event.target as Element).matches('input[type=file]')) {
        needsKey = true;
        event.preventDefault();
      }
    };
    this.focus(element);
    this.document.addEventListener('click', onFile, { capture: true });
    element.click();
    this.document.removeEventListener('click', onFile, { capture: true });
    return needsKey ? this.t('keyboardOnly') : this.t('pressing', { name });
  }

  private whatIsHere(): string {
    const fields = this.fields().map((f) => f.name);
    const buttons = buttonsOf(this.document, 'area').map((b) => b.name);
    return [
      this.t('here', { page: this.document.title }),
      fields.length > 0 ? this.t('fields', { names: fields.join(', ') }) : '',
      buttons.length > 0 ? this.t('buttons', { names: buttons.join(', ') }) : '',
    ]
      .filter(Boolean)
      .join(' ');
  }

  /** The keyboard and the voice may be used together; and a page may drop the field. */
  private follow(): void {
    const field = this.current();
    if (!field) {
      return;
    }
    const focused = this.document.activeElement;
    const moved = this.fields().find((f) => f.elements.some((e) => e === focused));
    if (moved && moved.elements[0] !== field.elements[0]) {
      this.current.set(moved);
      this.field.set(moved.elements[0]);
      this.history = [];
    } else if (!field.elements[0].isConnected) {
      this.end();
    }
  }

  private valueOf(field: Field): string {
    const [element] = field.elements;
    switch (field.kind) {
      case 'password':
        return '';
      case 'list':
        return (element as HTMLSelectElement).selectedOptions[0]?.text.trim() ?? '';
      case 'choices':
        return field.elements
          .filter((e) => (e as HTMLInputElement).checked)
          .map(nameOf)
          .join(', ');
      case 'check':
        return this.t((element as HTMLInputElement).checked ? 'yes' : 'no');
      default:
        return element.value;
    }
  }

  private optionsOf(field: Field): string[] {
    const [element] = field.elements;
    return element instanceof HTMLSelectElement
      ? [...element.options].map((o) => o.text.trim())
      : field.elements.map(nameOf);
  }

  private noOption(field: Field, said: string): string {
    return this.t('noOption', { said, options: this.optionsOf(field).join(', ') });
  }

  private spell(value: string): string {
    const names = signNames(this.i18n.translateObject('narrator.characters'));
    return [...value].map((c) => names.get(c) ?? c).join(', ') || this.t('empty');
  }

  /** The answer names the field already, so reading aloud must not say it again. */
  private focus(element: HTMLElement): void {
    this.narrator.handle(element);
    element.focus();
  }

  private tell(element: HTMLElement, type: string): void {
    this.narrator.handle(element);
    element.dispatchEvent(new Event(type, { bubbles: true }));
  }

  private fields(): Field[] {
    return fieldsOf(workingArea(this.document));
  }

  private map<T = string>(key: string): Record<string, T> {
    return this.i18n.translateObject(`dictation.${key}`) as Record<string, T>;
  }

  private t(key: string, params?: Record<string, unknown>): string {
    // A name or a dictated text may end with its own mark.
    return this.i18n.translate(`dictation.${key}`, params).replace(/([.!?…:])\.(?=\s|$)/g, '$1');
  }
}

/** Every word of the name was said, though maybe with another ending. */
function isWhole(said: string, name: string): boolean {
  return findNames(name, [said]).length > 0;
}
