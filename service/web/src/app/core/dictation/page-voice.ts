import { DOCUMENT, Injectable, computed, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import { Router } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { labelled, sentence, signNames, withoutDoubleMarks } from '../narrator/describe';
import { Narrator } from '../narrator/narrator';
import { Back } from '../screens/back';
import { Screen, isTextField } from '../screens/screen';
import { TOUCH_ONLY } from '../ui/touch';
import { normalizeTranscript } from '../voice/voice-command-matcher';
import { EditWords, replaceSaid } from './edit-text';
import {
  Button,
  Field,
  OWN_VOICE,
  TextField,
  buttonsOf,
  fieldsOf,
  isUnavailable,
  nameOf,
  workingArea,
} from './fields';
import { closestName, findNames } from './find-name';
import { letterDistance, soundsLike } from './sounds-like';
import { addText, spokenEmail, spokenNumber, spokenPassword } from './spoken-text';

type Command = 'form' | 'field' | 'press' | 'choose' | 'clear' | 'here' | 'where' | 'back';
type FieldCommand =
  'next' | 'previous' | 'erase' | 'undo' | 'read' | 'spell' | 'done' | 'help' | 'yes' | 'no';

interface Choice {
  name: string;
  element: HTMLElement;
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
/** How alike a name heard not quite right has to be; the person is asked before it is pressed. */
const LIKE_A_NAME = 0.6;
/** A shorter word may begin the name of a button by chance. */
const SHORTEST_START = 5;
const BOXES = 'input[type=checkbox], input[type=radio]';
/** What can be said about a field is told once in a visit. */
const GUIDE_KEY = 'sensepath.dictationGuide';
/** A name so much like the phrase is asked about without "натисни" before it. */
const NEARLY_A_NAME = 0.75;
/** In the middle of dictation the words may as well be a text. */
const SURELY_A_NAME = 0.7;

/**
 * Lets a person fill in any field and press any button of the open page by voice. It finds them by
 * the same names a screen reader says, so pages need no code of their own.
 */
@Injectable({ providedIn: 'root' })
export class PageVoice {
  private readonly i18n = inject(TranslocoService);
  private readonly document = inject(DOCUMENT);
  private readonly narrator = inject(Narrator);
  private readonly back = inject(Back);
  private readonly router = inject(Router);
  private readonly screen = inject(Screen);
  private readonly isTouch = inject(TOUCH_ONLY);

  /** A local action took effect, independently of any later server response. */
  readonly accepted = new Subject<void>();

  /** The field the person is in; commands like "next" and "clear" are about it. */
  private readonly current = signal<Field | null>(null);
  /** The person has asked to write: until they finish, the site only writes down and keeps silent. */
  private readonly writing = signal(false);
  /** The text of the field before every phrase, for "remove the last one". */
  private history: { before: string; after: string }[] = [];
  private readonly hinted = new Set<string>();
  private readonly explained = new WeakSet<Element>();
  /** Passwords which the person has begun to dictate. */
  private readonly spoken = new WeakSet<Element>();
  /** What a phrase may have meant; the person picks one by its number. */
  private choices: Choice[] = [];
  /** The final button whose warning was heard before the person went away, so it has to be told again. */
  private unwarned: Element | null = null;
  private stoppedQuestion: Button | null = null;

  /** The element that takes the dictation now. */
  readonly field = computed<HTMLElement | null>(() =>
    this.writing() ? (this.current()?.elements[0] ?? null) : null,
  );

  /** The person has been asked something and has not answered yet. */
  get waiting(): boolean {
    return this.choices.length > 0;
  }

  /** A check must not append the command to the address or end dictation. */
  checkEmail(said: string, repeat: boolean): string | null {
    const focused = this.document.activeElement;
    if (this.current()?.kind !== 'email' && !focused?.matches('input[type=email]')) return null;
    this.follow();
    const command = this.fieldCommand(said);
    if (command !== 'read' && command !== 'spell' && !(repeat && this.writing())) return null;
    const element = this.current()?.elements[0] ?? focused;
    return element instanceof HTMLInputElement && element.type === 'email'
      ? this.spell(element.value)
      : null;
  }

  /**
   * A phrase put right from what was heard is a command here. While a person dictates, anything else
   * is their text and stays as it was heard.
   */
  isCommandHere(phrase: string): boolean {
    this.follow();
    const field = this.current();
    if (!field || !isWritten(field) || !this.writing()) {
      return true;
    }
    const said = normalizeTranscript(phrase);
    return (
      this.fieldCommand(said) !== undefined ||
      this.isFormCommand(said) ||
      this.isButton(said) ||
      this.edited(field, said) !== null
    );
  }

  private isFormCommand(said: string): boolean {
    return this.map<string[]>('commands')['form'].includes(said);
  }

  /**
   * The words belong to the open field. While the person writes, a text takes everything except a
   * button of the page.
   */
  takes(transcript: string): boolean {
    this.follow();
    const field = this.current();
    if (!field) {
      return false;
    }
    const said = normalizeTranscript(transcript);
    const command = this.fieldCommand(said);
    if (isWritten(field) && !this.writing()) {
      return (
        (command !== undefined && !['done', 'yes', 'no'].includes(command)) ||
        this.edited(field, said) !== null
      );
    }
    if (command) {
      return true;
    }
    // "Fill in the form" said again is not a text of the form.
    if (isWritten(field) && this.isFormCommand(said)) {
      return false;
    }
    // "Номер два" is a button and never a part of an address.
    if (field.kind === 'email' && this.narrator.on() && this.isButtonNumber(said)) {
      return false;
    }
    switch (field.kind) {
      case 'text':
      case 'email':
      case 'password':
        return !this.isButton(said);
      case 'number':
        return this.isNumberFor(field, said);
      case 'list':
      case 'choices':
        return (
          this.numberAmong(this.optionsOf(field), said) >= 0 ||
          findNames(said, this.optionsOf(field)).length > 0
        );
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
  handle(transcript: string, alternatives: string[] = []): string | null {
    const answer = this.answer(transcript);
    if (answer !== null) {
      return answer;
    }
    const said = normalizeTranscript(transcript);
    if (this.takes(transcript)) {
      return this.inField(this.current()!, transcript, said, alternatives);
    }
    return (
      this.pressNumber(said) ??
      this.answerWindow(said) ??
      this.startGuide(said) ??
      this.command(this.withoutPoliteness(said)) ??
      this.pressBare(said) ??
      this.eraseOnly(said) ??
      this.noNumber(said) ??
      this.suggestNear(said)
    );
  }

  /** After the last answer the person is on the button, and there is one field that can be meant. */
  private eraseOnly(said: string): string | null {
    const [field, ...others] = this.fields();
    const { erase } = this.map<string[]>('inField');
    const isOurs = field && isWritten(field) && !hasOwnVoice(field);
    if (!isOurs || others.length > 0 || !erase.includes(said)) {
      return null;
    }
    this.write(field, '');
    this.focus(field.elements[0]);
    return this.t('erased');
  }

  /** A window has asked "Заблокувати?": "так" and "ні" are answers to it, whatever its buttons are called. */
  private answerWindow(said: string): string | null {
    const isYes = (this.i18n.translateObject('voice.yesPhrases') as string[]).includes(said);
    if (!this.narrator.on() || (!isYes && said !== this.t('no'))) {
      return null;
    }
    const button = workingArea(this.document).querySelector<HTMLButtonElement>(
      `[role=alertdialog] ${isYes ? '.accept' : '.refuse'}`,
    );
    return button && this.press({ element: button, name: nameOf(button) });
  }

  /** "Далі" starts the next step that the page offers, as Enter does. */
  private startGuide(said: string): string | null {
    const words = this.i18n.translateObject('dictation.guideWords') as string[];
    const element = this.narrator.on() && words.includes(said) ? this.screen.guide() : null;
    return element && this.press({ element, name: nameOf(element) });
  }

  /** "Так" said to "1. Так. 2. Ні." needs no "натисни". Another program may say such names itself. */
  private pressBare(said: string): string | null {
    if (!this.narrator.on()) {
      return null;
    }
    const named = buttonsOf(this.document, 'area').map((button) => ({
      button,
      name: normalizeTranscript(button.name),
    }));
    // "Показати ще" is the whole name of "Показати ще, лишилося: 8"; the rest only tells about it.
    const whole = named.filter(
      ({ name, button }) =>
        name === said || normalizeTranscript(button.name.split(/[,.:](?!\d)/)[0]) === said,
    );
    // "Речі в дома" and "речей вдома" are "Речі вдома".
    const exact =
      whole.length > 0
        ? whole
        : named.filter(
            ({ name }) => findNames(said, [name]).length + findNames(name, [said]).length > 1,
          );
    // "Так" is enough for "Так, увійти": the page has asked, and this is the answer.
    const yes = this.i18n.translateObject('voice.yesPhrases') as string[];
    const isAnswer = said === this.t('no') || yes.includes(said);
    const found =
      exact.length > 0 || !isAnswer
        ? exact
        : named.filter(({ name }) => name.startsWith(`${said} `));
    const [button, ...others] = found.map((f) => f.button);
    if (!button || others.length > 0) {
      return null;
    }
    return button.element.matches(FINAL) && !this.isAnswerToWarning(button)
      ? this.makeSure(button)
      : this.press(button);
  }

  /** "Увесь дім" is nearly "Весь дім": asked about before the phrase is compared with other pages. */
  private suggestNear(said: string): string | null {
    if (!this.narrator.on() || said.length < SHORTEST_START) return null;
    const buttons = buttonsOf(this.document, 'area');
    const names = buttons.map(({ name }) => name);
    const button = buttons[closestName(said, names, NEARLY_A_NAME)];
    return button ? this.suggest(this.saidWhole(said)[0] ?? button) : null;
  }

  /** "Зберегти конфігурацію" says all of "Зберегти", and only one word of "Видалити конфігурацію". */
  private saidWhole(said: string): Button[] {
    return buttonsOf(this.document, 'area').filter(
      ({ name }) => findNames(actionOf(name), [said]).length > 0,
    );
  }

  /** "Так, видалити": the page has warned and asked already, and this button is the answer. */
  private isAnswerToWarning({ element, name }: Button): boolean {
    if (element === this.unwarned) return false;
    const yes = this.i18n.translateObject('voice.yesPhrases') as string[];
    return yes.some((word) => normalizeTranscript(name).startsWith(`${word} `));
  }

  /**
   * "Оплатити підписку" names the page, and once the person is there, its button "Оплатити". Null when
   * no button, or more than one, has all its words in what was said.
   */
  pressHere(said: string): string | null {
    const found = this.saidWhole(said);
    const [button, ...others] = found;
    if (!button || others.length > 0) return null;
    return button.element.matches(FINAL) ? this.makeSure(button) : this.press(button);
  }

  /** "Оплатити" begins the name of one button only: the person is asked about it, not about a page. */
  suggestHere(said: string): string | null {
    if (said.length < SHORTEST_START) return null;
    const buttons = buttonsOf(this.document, 'area');
    const begun = buttons.filter(({ name }) =>
      `${normalizeTranscript(name)} `.startsWith(`${said} `),
    );
    // "Переглянути речі" is "Переглянути або прибрати речі", with a word left out.
    const similar =
      begun.length === 0 && said.includes(' ')
        ? findNames(
            said,
            buttons.map(({ name }) => name),
          ).map((i) => buttons[i])
        : begun;
    const [button, ...others] = similar;
    return button && others.length === 0 ? this.suggest(button) : null;
  }

  /** "Два" or "номер два" presses the button with this number, as the key does. */
  private pressNumber(said: string): string | null {
    const number = this.numberIn(said);
    // The numbers are told only where the site reads itself.
    const element = this.narrator.on() && number ? this.screen.keyed()[number - 1] : undefined;
    if (!element) {
      return null;
    }
    const button = { element, name: nameOf(element) };
    return element.matches(FINAL) ? this.makeSure(button) : this.press(button);
  }

  /** Nothing but a number, which picks a button or one of the choices. */
  isNumber(said: string): boolean {
    return this.numberIn(said) !== undefined;
  }

  private numberIn(phrase: string): number | undefined {
    const said = this.withoutPoliteness(phrase);
    const start = this.startOf(said, 'numberWords');
    const end = this.list('numberEnds').find((word) => said.endsWith(` ${word}`));
    // The browser may write "номер три" as "No 3".
    const word = said
      .slice(start ? start.length + 1 : 0, end ? -end.length - 1 : undefined)
      .replace(/^no ?(?=\d$)/, '');
    return /^\d$/.test(word) ? Number(word) : this.map<number>('numbers')[word];
  }

  private isButtonNumber(said: string): boolean {
    return this.startOf(said, 'buttonNumber') !== undefined && this.isNumber(said);
  }

  /** The longest of these words with which the phrase begins. */
  private startOf(said: string, key: string): string | undefined {
    return this.list(key)
      .filter((word) => said.startsWith(`${word} `))
      .sort((a, b) => b.length - a.length)[0];
  }

  private list(key: string): string[] {
    return this.i18n.translateObject(`dictation.${key}`) as string[];
  }

  /** "Номер вісім" where there are five. */
  private noNumber(said: string): string | null {
    const isNumbered = (this.i18n.translateObject('dictation.numberWords') as string[]).some(
      (word) =>
        said.startsWith(`${word} `) &&
        spokenNumber(said.slice(word.length), this.map('numbers')) !== null,
    );
    return this.narrator.on() && isNumbered ? this.t('noButton', { said }) : null;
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
    this.stoppedQuestion = null;
  }

  /** Silence cancels the answer. Only an explicit repeat may reopen the same confirmation. */
  stopQuestion(): void {
    const choice = this.choices.length === 1 ? this.choices[0] : null;
    this.forget();
    if (choice?.element.matches(FINAL)) this.stoppedQuestion = choice;
  }

  /** The person was away: a "yes" they say now may be for somebody else. A list with numbers stays. */
  interrupt(): void {
    this.unwarned = workingArea(this.document).querySelector(FINAL);
    if (this.choices.length === 1) this.stopQuestion();
  }

  repeatQuestion(): string | null {
    const choice = this.stoppedQuestion;
    this.stoppedQuestion = null;
    return choice?.element.isConnected && workingArea(this.document).contains(choice.element)
      ? this.makeSure(choice)
      : null;
  }

  /**
   * The answer to a question of the page: one of several by its number, the only one by a plain yes.
   * Any other phrase drops the question and is left to others.
   */
  answer(transcript: string): string | null {
    const choices = this.choices;
    const stopped = this.stoppedQuestion;
    this.forget();
    const whole = normalizeTranscript(transcript);
    // "Натисни так" is a yes, unless the page has a button with this name.
    const press = this.map<string[]>('commands')['press'].find((p) => whole.startsWith(`${p} `));
    const said = press && !this.isButton(whole) ? whole.slice(press.length + 1) : whole;
    if (
      choices.length === 1 &&
      (choices[0].element.matches(FINAL) || choices[0].element.matches('input[type=email]')) &&
      said === this.t('no')
    ) {
      return this.t('cancelled');
    }
    const number =
      choices.length > 1
        ? spokenNumber(said, this.map<number>('numbers'))
        : (this.i18n.translateObject('voice.yesPhrases') as string[]).includes(said)
          ? 1
          : null;
    // A "yes" to a stopped question does nothing, and the question can still be repeated.
    if (number !== null && choices.length === 0) this.stoppedQuestion = stopped;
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
    const said = this.withoutPoliteness(normalizeTranscript(transcript));
    const option = this.optionBegun(said);
    if (option) return this.set(option, true, nameOf(option));
    const only = this.current() ? null : this.chosenInTheOnlyList(said);
    if (only !== null) return only;
    const guessed = this.guess(said);
    if (guessed !== null) {
      return guessed;
    }
    if ((this.i18n.translateObject('dictation.cancelWords') as string[]).includes(said)) {
      if (this.back.closeWindow()) {
        this.end();
        return this.t('windowClosed');
      }
      // "Скасувати незавершену оплату" begins with the same word, and may be meant.
      return this.suggestHere(said) ?? this.t('nothingToCancel');
    }
    const field = this.current();
    if (!field && this.narrator.on() && said === this.map<string>('guideWords')[0]) {
      // Nothing leads further by itself: one of these has to be chosen.
      return this.whatIsHere();
    }
    if (field && isWritten(field) && !this.writing()) {
      return this.t('howToWrite');
    }
    // "Оплатити" is not one of the options but the button below them.
    const button = field && !isWritten(field) ? this.suggestHere(said) : null;
    if (button) return button;
    return field && this.inField(field, transcript, normalizeTranscript(transcript));
  }

  /** Goes to one field; with `write` what the person says next is written into it. */
  begin(element: TextField, write = false): string {
    this.forget();
    const field = this.fields().find((f) => f.elements.includes(element));
    return field ? this.open(field, write) : this.t('noFields');
  }

  end(): void {
    this.forget();
    this.current.set(null);
    this.writing.set(false);
    this.history = [];
  }

  /** A second press on the microphone also finishes an address. */
  finishWithButton(): string {
    const field = this.current();
    if (field?.kind === 'email') return this.finish(field);
    this.end();
    return this.t('done');
  }

  private command(said: string): string | null {
    // "Зніми" is often heard as "зміни"; with the name of a box it can mean nothing else.
    for (const word of this.i18n.translateObject('dictation.heardAsClear') as string[]) {
      const name = said.startsWith(`${word} `) ? said.slice(word.length + 1) : '';
      if (name && findNames(name, this.boxes().map(nameOf)).length > 0) {
        return this.mark(name, false);
      }
    }
    const phrases = this.i18n.translateObject('dictation.commands') as Record<Command, string[]>;
    const found = (Object.entries(phrases) as [Command, string[]][])
      .flatMap(([command, list]) => list.map((phrase) => ({ command, phrase })))
      .sort((a, b) => b.phrase.length - a.phrase.length)
      .find(
        ({ command, phrase }) =>
          // "Пиши в підтримку" is not about the form.
          said === phrase || (command !== 'form' && said.startsWith(`${phrase} `)),
      );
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
        return rest ? this.pressNamed(rest) : this.whatIsHere();
      case 'choose':
        // "Вибери речі вдома" where the choices are buttons.
        return this.boxes().length > 0 || !rest ? this.mark(rest, true) : this.chooseButton(rest);
      case 'clear':
        return this.mark(rest, false);
      case 'here':
        return rest ? null : this.whatIsHere();
      case 'where':
        return rest ? null : this.t('here', { page: this.title() });
      case 'back':
        return rest ? null : this.goBack();
    }
  }

  private chooseButton(said: string): string {
    const names = buttonsOf(this.document, 'area').map(({ name }) => name);
    const isHere = findNames(said, names).length > 0 || closestName(said, names, LIKE_A_NAME) >= 0;
    return isHere ? this.pressNamed(said) : this.t('noOptions');
  }

  private goBack(): string {
    if (this.back.closeWindow()) {
      this.end();
      return this.t('windowClosed');
    }
    if (this.back.way() === null) {
      return this.t('noWayBack');
    }
    this.end();
    this.back.go();
    return '';
  }

  /** "Feel in the form" is "fill in the form", and "filled email" is "field email" where there is one. */
  private guess(said: string): string | null {
    const phrases = this.map<string[]>('commands');
    if (said.length <= 48 && !this.canRecover(said)) return null;
    if (
      /^(?:в[ае]ст[еи]в?|wester в) форму$/u.test(said) &&
      phrases['form'].includes('ввести форму')
    )
      return this.openForm();
    const command = GUESSED.find((c) => phrases[c].some((phrase) => soundsLike(said, phrase)));
    if (command) {
      return this.run(command, '');
    }
    const fields = this.fields();
    const names = fields.map((f) => f.name);
    for (const word of this.i18n.translateObject('dictation.heardAsField') as string[]) {
      const [index] = said.startsWith(`${word} `) ? findNames(said.slice(word.length), names) : [];
      if (index !== undefined) {
        return this.open(fields[index], true);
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

  /** Writes into the field where the person is or into the first one. */
  private openForm(): string {
    this.follow();
    const fields = this.fields();
    const field =
      fields.find((f) => f.elements.some((el) => el === this.document.activeElement)) ??
      this.current() ??
      fields[0];
    return field ? this.open(field, true) : this.t('noFields');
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
      : this.open(fields[index], true);
  }

  private open(field: Field, write: boolean): string {
    if (hasOwnVoice(field)) {
      this.end();
      this.focus(field.elements[0]);
      return this.i18n.translate('code.sayNow');
    }
    this.current.set(field);
    this.writing.set(write);
    this.history = [];
    this.focus(field.elements[0]);
    const hints = [
      ...(field.kind === 'email' ? ['hintEmail'] : []),
      isWritten(field) ? 'hintText' : 'hint',
    ];
    if (write) {
      return [this.prompt(field), ...hints.map((hint) => this.once(hint))]
        .filter(Boolean)
        .join(' ');
    }
    return isWritten(field) ? this.beforeWriting(field) : this.prompt(field);
  }

  /** Before the first field of a visit a person hears all that can be said there; later one sentence. */
  private beforeWriting(field: Field): string {
    if (sessionStorage.getItem(GUIDE_KEY)) {
      return [this.prompt(field), this.contentOf(field) ? '' : this.goesOn()]
        .filter(Boolean)
        .join(' ');
    }
    sessionStorage.setItem(GUIDE_KEY, 'told');
    const isFilled = this.contentOf(field) !== '';
    return isFilled || field.kind === 'password'
      ? `${this.prompt(field)} ${this.guide(field, { start: false, next: !isFilled })}`
      : `${sentence(field.name)} ${this.guide(field)}`;
  }

  /** "Допомога" in a field is about the field; null anywhere else. */
  help(): string | null {
    this.follow();
    const field =
      this.current() ??
      this.fields().find((f) => f.elements.some((el) => el === this.document.activeElement));
    return field && isWritten(field) && !hasOwnVoice(field) ? this.helpIn(field) : null;
  }

  private helpIn(field: Field): string {
    return `${this.guide(field)} ${this.t('guide.buttons')}`;
  }

  /** What can be said in a field, in the order in which a person needs it. */
  private guide({ kind }: Field, { start, next } = { start: true, next: true }): string {
    const isPassword = kind === 'password';
    const keys = [
      start ? 'start' : '',
      kind === 'email' ? 'email' : '',
      'finish',
      'check',
      'fix',
      isPassword ? '' : 'replace',
      !next ? '' : this.isTouch ? 'nextTouch' : 'next',
      'again',
    ];
    return keys
      .filter(Boolean)
      .map((key) => this.t(`guide.${key}`))
      .join(' ');
  }

  /** What Enter does in the field. */
  private goesOn(): string {
    const [button] = this.screen.keyed();
    if (this.isTouch || !button) return '';
    return button.matches(NEXT)
      ? this.t('enterNext')
      : this.t('enterPresses', { button: nameOf(button) });
  }

  /** How to say a password is told once for each field, and the rules are for a new one only. */
  private passwordPrompt({ name, elements: [input] }: Field): string {
    const stage = this.writing() ? 'password' : 'askPassword';
    if (this.explained.has(input)) {
      return this.t(this.writing() ? this.onceIn(input) : 'ask', { name });
    }
    this.explained.add(input);
    if (this.writing()) this.spoken.add(input);
    const isNew = input.getAttribute('autocomplete') === 'new-password';
    const rules = (isNew && input.getAttribute('aria-describedby')?.split(' ')) || [];
    const text = rules.map((id) => this.document.getElementById(id)?.textContent?.trim());
    return [this.t(stage, { name }), ...text.map((rule) => rule && `${rule}.`)]
      .filter(Boolean)
      .join(' ');
  }

  /** How to dictate a password is told when it is dictated for the first time. */
  private onceIn(input: Element): string {
    const key = this.spoken.has(input) ? 'passwordAgain' : 'password';
    this.spoken.add(input);
    return key;
  }

  /** What is explained the first time only. */
  private once(key: string): string {
    if (this.hinted.has(key)) {
      return '';
    }
    this.hinted.add(key);
    return this.t(key);
  }

  private prompt(field: Field): string {
    const { kind, name } = field;
    const value = this.valueOf(field);
    switch (kind) {
      case 'text':
      case 'email':
        return this.t(this.promptKey(value), {
          name,
          value: this.readBack(field, value),
        });
      case 'number':
        // "Поріг: 50%" tells its value better than the field does.
        return (name.includes(value) && value) || /\d/.test(name)
          ? this.t('numberNamed', { name })
          : this.t('number', { name, value: value || this.t('empty') });
      case 'password': {
        const typed = this.contentOf(field);
        const filled = typed ? this.t('passwordLength', { count: typed.length }) : '';
        return `${this.passwordPrompt(field)} ${filled}`.trim();
      }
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

  private promptKey(value: string): string {
    if (this.writing()) return value ? 'textFilled' : 'text';
    return value ? `askFilled${this.isTouch ? 'Touch' : ''}` : 'ask';
  }

  private inField(
    field: Field,
    transcript: string,
    said: string,
    alternatives: string[] = [],
  ): string {
    const command = this.fieldCommand(said);
    const isYesOrNo = command === 'yes' || command === 'no';
    if (field.kind === 'check' && isYesOrNo) {
      return this.set(field.elements[0] as HTMLInputElement, command === 'yes', field.name);
    }
    // "Ні" is an answer, not a part of an address.
    if (field.kind === 'email' && isYesOrNo) {
      return this.t('answerNotAddress');
    }
    switch (command) {
      case 'next':
        return this.step(1);
      case 'previous':
        return this.step(-1);
      case 'done':
        return this.finish(field);
      case 'read':
        // A password is told only by its length; "read letter by letter" says it aloud.
        return field.kind === 'password'
          ? this.readBack(field, this.contentOf(field))
          : labelled(field.name, this.readBack(field, this.valueOf(field)) || this.t('empty'));
      case 'spell':
        return this.spell(this.contentOf(field));
      case 'erase':
        if (isWritten(field)) {
          this.write(field, '');
          return this.t(this.writing() ? 'erased' : 'erasedAsk');
        }
        break;
      case 'help':
        return this.helpIn(field);
      case 'undo': {
        const previous = this.history.pop();
        if (previous === undefined) return this.t('nothingToUndo');
        if (this.contentOf(field) !== previous.after) {
          this.history = [];
          return this.t('changedField');
        }
        this.type(field.elements[0] as TextField, previous.before);
        const value = this.readBack(field, this.contentOf(field));
        return this.t('written', { value: value || this.t('empty') });
      }
    }
    if (
      field.kind === 'text' &&
      /^замін[а-яіїє]+ .+ на[а-яіїє ]+$/u.test(said) &&
      this.edited(field, said) === null &&
      (this.i18n.translateObject('dictation.edit') as unknown as EditWords).replace.includes(
        'заміни',
      )
    ) {
      return this.t('repeatEdit');
    }
    if (field.kind === 'email' && this.uncertainEdit(said)) return this.t('repeatEdit');
    const options: { position: number; value: string }[] = [];
    const edited = this.edited(field, said, options);
    if (options.length) {
      const before = this.valueOf(field);
      const element = field.elements[0];
      this.choices = options.slice(0, MOST_CHOICES).map(({ position, value }) => ({
        element,
        name: this.t('position', { position }),
        take: () =>
          this.current() === field &&
          this.document.activeElement === element &&
          this.valueOf(field) === before
            ? this.write(field, value)
            : this.t('changedField'),
      }));
      return this.t('whichLetter', { names: this.numbered() });
    }
    if (edited === '') {
      this.write(field, '');
      return this.t('erased');
    }
    if (edited === false) {
      if (field.kind === 'password') return this.t('passwordEdit');
      if (field.kind === 'email') {
        const proposal = this.proposeLetter(field, said, alternatives);
        if (proposal) return proposal;
      }
      return field.kind === 'email' ? this.t('repeatEdit') : this.t('nothingToReplace', { said });
    }
    return edited === null ? this.dictate(field, transcript, said) : this.write(field, edited);
  }

  /** Ask about a single plausible one-character change, never apply a lower-ranked guess silently. */
  private proposeLetter(field: Field, said: string, alternatives: string[]): string | null {
    if (!this.canRecover(said)) return null;
    const words = this.i18n.translateObject('dictation.edit') as unknown as EditWords;
    const verb = words.replace.find((v) => said.startsWith(v + ' '));
    if (!verb) return null;
    const before = this.valueOf(field);
    const candidates = new Set<string>();
    for (const text of [said, ...alternatives.map(normalizeTranscript)]) {
      if (!text.startsWith(verb + ' ') || !this.canRecover(text)) continue;
      const choices: { position: number; value: string }[] = [];
      // English speech can turn "with Y" into "was why". Only use this to ask a question.
      const proposal = words.with.includes('with') ? text.replace(/ was (\w+)$/, ' with $1') : text;
      const value = this.edited(field, proposal, choices);
      if (!value || choices.length || value.length !== before.length) continue;
      if ([...value].filter((c, i) => before[i] !== c).length === 1) candidates.add(value);
    }
    if (candidates.size !== 1) return null;
    const [value] = candidates;
    const index = [...value].findIndex((c, i) => before[i] !== c);
    const question = this.t('confirmLetter', {
      position: index + 1,
      from: this.spell(before[index]),
      to: this.spell(value[index]),
    });
    const element = field.elements[0];
    this.choices = [
      {
        element,
        name: question,
        take: () =>
          this.current() === field &&
          this.document.activeElement === element &&
          this.valueOf(field) === before
            ? this.write(field, value)
            : this.t('changedField'),
      },
    ];
    return question;
  }

  /** An edit verb alone is insufficient to change an address. */
  private uncertainEdit(said: string): boolean {
    if (!this.canRecover(said)) return false;
    const words = this.i18n.translateObject('dictation.edit') as unknown as EditWords;
    const [verb, ...rest] = said.split(' ');
    if (!rest.length) return false;
    const verbs = [...words.replace, ...words.remove];
    if (verbs.includes(verb)) return false;
    if (
      rest.some((word) => words.letter.includes(word)) &&
      rest.some((word) => words.places[word] === -1)
    )
      return true;
    if (words.replace.includes('заміни') && /^замін/u.test(verb)) {
      return this.edited(this.current()!, said) === null;
    }
    return (
      verbs.some((v) => v.length >= 5 && !v.includes(' ') && letterDistance(verb, v) <= 2) &&
      rest.some((word) => [...words.letter, ...words.with, ...words.word].includes(word))
    );
  }

  /** The person has said everything: what is written is read once. */
  private finish(field: Field): string {
    if (!isWritten(field)) {
      this.end();
      return this.t('done');
    }
    this.writing.set(false);
    const value = this.contentOf(field);
    if (!value) {
      return this.t('nothingWritten');
    }
    if (field.kind === 'password') {
      return [this.readBack(field, value), this.once('correctPassword')].filter(Boolean).join(' ');
    }
    if (field.elements[0].matches('[data-thing-search]')) return this.searchResult(value);
    const written = this.t('written', { value: this.readBack(field, value) });
    const submit = field.elements[0].closest('form')?.querySelector('button[type=submit]');
    const isLine = field.elements[0] instanceof HTMLInputElement;
    const isLast = this.fields().at(-1)?.elements[0] === field.elements[0];
    if (
      submit &&
      !submit.hasAttribute('data-next') &&
      isLine &&
      (field.kind === 'email' || isLast)
    ) {
      const key = this.isTouch ? 'sendFormTouch' : 'sendForm';
      return `${written} ${this.t(key, { button: nameOf(submit) })}`;
    }
    const check = field.kind === 'email' ? this.once('checkEmail') : '';
    return [written, check || this.once('correct')].filter(Boolean).join(' ');
  }

  private searchResult(value: string): string {
    const first = this.fields().find((f) => f.elements[0].matches('input[data-class]'));
    if (!first) return this.t('searchEmpty', { value });
    const result = this.t(this.valueOf(first) === this.t('yes') ? 'searchChosen' : 'searchResult', {
      name: first.name,
    });
    return normalizeTranscript(value) === normalizeTranscript(first.name)
      ? result
      : `${this.t('written', { value })} ${result}`;
  }

  /** The text of the field after "replace the first letter…", null when it is not a correction. */
  private edited(
    field: Field,
    said: string,
    options?: { position: number; value: string }[],
  ): string | false | null {
    if (field.kind === 'password') {
      // A password is not edited letter by letter, and such a command must not become a part of it.
      const { replace, remove } = this.i18n.translateObject(
        'dictation.edit',
      ) as unknown as EditWords;
      const isEdit = [...replace, ...remove].some((verb) => said.startsWith(`${verb} `));
      return isEdit ? false : null;
    }
    if (field.kind !== 'text' && field.kind !== 'email') {
      return null;
    }
    const words = this.i18n.translateObject('dictation.edit') as unknown as EditWords;
    const latin = field.kind === 'email' ? this.i18n.translateObject('latin') : null;
    const before = this.valueOf(field);
    const result = replaceSaid(before, said, words, latin, options);
    if (result === before) {
      options?.splice(0);
      return false;
    }
    if (
      result === null &&
      latin &&
      [...words.replace, ...words.remove].some((verb) => said.startsWith(verb + ' '))
    )
      return false;
    return result;
  }

  /** Only promote a nearby, unambiguous, non-editing command in the current field. */
  selectTranscript(first: string, alternatives: string[]): string {
    this.follow();
    if (!this.field() || this.current()?.kind !== 'email' || this.waiting) return first;
    const said = normalizeTranscript(first);
    if (!this.canRecover(said) || this.fieldCommand(said)) return first;
    const phrases = this.map<string[]>('inField');
    const matches = alternatives
      .map(normalizeTranscript)
      .filter(
        (candidate) =>
          ['spell', 'read', 'done'].some((key) => phrases[key].includes(candidate)) &&
          candidate.length >= 7 &&
          letterDistance(said, candidate) <= Math.ceil(candidate.length / 4),
      );
    return new Set(matches).size === 1 ? matches[0] : first;
  }

  private canRecover(said: string): boolean {
    return said.length <= 48 && !/(^| )(не|ні|без|no|not|never|don't|dont|do not)( |$)/u.test(said);
  }

  private fieldCommand(said: string): FieldCommand | undefined {
    const phrases = this.map<string[]>('inField') as Record<FieldCommand, string[]>;
    const find = (text: string) =>
      (Object.keys(phrases) as FieldCommand[]).find((c) => phrases[c].includes(text));
    const now = this.current();
    // Somewhere else "help" is about the whole site.
    const isText = now !== null && isWritten(now);
    const command = find(said) ?? (isText ? find(this.withoutPoliteness(said)) : undefined);
    const exact = command === 'help' && !isText ? undefined : command;
    if (exact || !this.writing()) return exact;
    // "Тихо" and "повтори" speak to the site in the middle of dictation too.
    const site = this.i18n.translateObject('voice.commands') as Record<'stop' | 'repeat', string[]>;
    if (site.stop.includes(said)) return 'done';
    if (site.repeat.includes(said)) return 'read';
    if (!this.canRecover(said)) return exact;
    const field = this.current();
    if (field?.kind !== 'email' && field?.kind !== 'text') return;
    const request = this.withoutPoliteness(said);
    if (field.kind === 'email') {
      // Only the most recent voice change in this field can be undone.
      if (this.i18n.translateObject<string[]>('dictation.emailUndo').includes(request))
        return 'undo';
      if (
        phrases.done.includes('закінчити введення') &&
        /^закінчи(?:ти|ть|тися) в[веиа]{1,3}д[аеин][ньяюа]{1,4}$/u.test(request)
      )
        return 'done';
      if (
        phrases.spell.includes('прочитай по буквах') &&
        /^пр[а-яіїє]{1,5}ай по ?бук[а-яії]{0,4}(?: в[а-яіїє]{2,10})?$/u.test(request)
      )
        return 'spell';
    }
    for (const key of ['spell', 'read', 'done'] as const) {
      if (
        phrases[key].some(
          (phrase) =>
            request === phrase ||
            (field.kind === 'email' &&
              key !== 'read' &&
              phrase.includes(' ') &&
              Math.abs(request.split(' ').length - phrase.split(' ').length) <= 1 &&
              request[0] === phrase[0] &&
              (soundsLike(request, phrase) ||
                (phrase.length === 8 && letterDistance(request, phrase) === 1))),
        )
      )
        return key;
    }
    return undefined;
  }

  /** "Натисни зберегти" with the full name of a button that is on the page. */
  private isButton(transcript: string): boolean {
    const said = this.withoutPoliteness(transcript);
    const names = buttonsOf(this.document, 'area').map((b) => normalizeTranscript(b.name));
    return this.map<string[]>('commands')['press'].some((phrase) => {
      const name = said.startsWith(`${phrase} `) ? said.slice(phrase.length + 1) : '';
      return names.includes(name) || closestName(name, names, SURELY_A_NAME) >= 0;
    });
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
    const before = this.contentOf(field);
    const [element] = field.elements;
    switch (field.kind) {
      case 'password': {
        const part = spokenPassword(
          transcript,
          this.map('email'),
          this.map('numbers'),
          this.i18n.translateObject('latin'),
          this.i18n.translateObject('dictation.capital'),
          (this.i18n.translateObject('dictation.edit') as unknown as EditWords).letter,
        );
        return part ? this.write(field, before + part) : this.prompt(field);
      }
      case 'check':
        return this.t('noAnswer');
      case 'list': {
        const list = element as HTMLSelectElement;
        const index = this.optionSaid(field, said);
        if (index === undefined) {
          return this.noOption(field, said);
        }
        list.selectedIndex = index;
        this.tell(list, 'change');
        if (this.valueOf(field) !== before) this.accepted.next();
        return this.t('chosen', { value: this.valueOf(field) });
      }
      case 'choices': {
        const options = this.optionsOf(field);
        const index = this.optionSaid(field, said);
        return index === undefined
          ? this.noOption(field, said)
          : this.set(field.elements[index] as HTMLInputElement, true, options[index]);
      }
      case 'number': {
        const number = spokenNumber(transcript, this.map('numbers'));
        if (number === null) return this.t('noNumber');
        // A share is said in percent: "70" is 0.7.
        const { min, max } = element as HTMLInputElement;
        const isShare = max !== '' && Number(max) <= 1;
        const asked = isShare && number >= 1 ? number / 100 : number;
        const written = this.write(field, `${asked}`);
        const now = Number((element as HTMLInputElement).value);
        const said = isShare ? this.t('written', { value: `${Math.round(now * 100)}%` }) : written;
        if (max !== '' && asked > Number(max)) return `${said} ${this.t('most')}`;
        return min !== '' && asked < Number(min) ? `${said} ${this.t('least')}` : said;
      }
      case 'email': {
        const part = spokenEmail(transcript, this.map('email'), this.i18n.translateObject('latin'));
        if (!part) {
          return this.t('noAddress');
        }
        // Confirm long alphanumeric suffixes after a complete domain.
        // Keep the original until the speaker explicitly confirms the suffix.
        if (
          (/^[^@]+@[^@]+\.[a-z]{2,}$/i.test(before) ||
            (/^[^@]+@[^@]+\.$/.test(before) && said.includes(' '))) &&
          ((/^[a-z0-9]+$/i.test(part) && part.length > 3) || part === '-')
        ) {
          const suffix = this.spell(part);
          this.choices = [
            {
              element,
              name: suffix,
              take: () =>
                this.current() === field &&
                this.document.activeElement === element &&
                this.valueOf(field) === before
                  ? this.write(field, before + part)
                  : this.t('changedField'),
            },
          ];
          return this.t('confirmSuffix', { suffix });
        }
        // Said again from the beginning rather than continued.
        const again = part.includes('@') && before.includes('@');
        return this.writeDown(field, again ? part : before + part);
      }
      case 'text':
        return this.writeDown(
          field,
          addText(before, transcript, this.map('marks'), element instanceof HTMLTextAreaElement),
        );
    }
  }

  /** "Три" and "три місяці" choose "3". */
  private numberAmong(options: string[], said: string): number {
    const number = spokenNumber(said, this.map('numbers'));
    return number === null ? -1 : options.indexOf(String(number));
  }

  private optionSaid(field: Field, said: string): number | undefined {
    const options = this.optionsOf(field);
    const number = this.numberAmong(options, said);
    if (number >= 0) return number;
    const [index = closestName(said, options, SURELY_A_NAME)] = findNames(said, options);
    return index < 0 ? undefined : index;
  }

  /** Nothing is said while the person dictates, unless not everything fits. */
  private writeDown(field: Field, value: string): string {
    const said = this.write(field, value);
    return this.valueOf(field) === value ? '' : said;
  }

  private write(field: Field, value: string): string {
    const element = field.elements[0] as TextField;
    const before = element.value;
    if (this.history.length && this.history.at(-1)?.after !== before) this.history = [];
    const max = element.maxLength;
    const fits = max < 0 || value.length <= max;
    this.type(element, fits ? value : value.slice(0, max), fits);
    if (before !== element.value) this.history.push({ before, after: element.value });
    const written = { value: this.readBack(field, element.value) };
    if (fits && field.kind === 'password') return written.value;
    return fits ? this.t('written', written) : this.t('tooLong', { ...written, max });
  }

  private type(element: TextField, value: string, complete = true): void {
    // A slider keeps the number inside its limits by itself, a number field does not.
    const previous = element.value;
    element.value = value;
    if (element instanceof HTMLInputElement && element.validity?.rangeOverflow) {
      element.value = element.max;
    } else if (element instanceof HTMLInputElement && element.validity?.rangeUnderflow) {
      element.value = element.min;
    }
    this.tell(element, 'input');
    this.tell(element, 'change');
    if (complete && element.value === value && value !== previous) this.accepted.next();
  }

  private step(by: number): string {
    const fields = this.fields();
    const now = this.current()!.elements[0];
    const index = fields.findIndex((f) => f.elements.includes(now));
    const next = fields[index + by];
    if (next) {
      return this.open(next, this.writing());
    }
    if (by < 0) {
      return this.goBack();
    }
    this.end();
    const submit = now.form?.querySelector<HTMLElement>('button[type=submit], [type=submit]');
    if (!submit) {
      return this.t('last');
    }
    if (submit.matches(NEXT)) {
      // Another question of the same form comes after this one; it asks for itself.
      if (!isUnavailable(submit)) this.accepted.next();
      submit.click();
      return '';
    }
    if (this.isReady(now, submit)) {
      this.accepted.next();
      submit.click();
      return '';
    }
    this.focus(submit);
    return this.t('lastButton', { button: nameOf(submit) });
  }

  /** Nothing is missing and the button can be taken back or asks itself, so "далі" is enough. */
  private isReady(field: Element, submit: HTMLElement): boolean {
    return (
      isTextField(field) &&
      (field as TextField).value.trim() !== '' &&
      !submit.matches(FINAL) &&
      !isUnavailable(submit)
    );
  }

  /** "Познач ключі" works without opening the field first. */
  private mark(said: string, on: boolean): string {
    const options = this.boxes();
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

  /** "Англійська" on a page that asks nothing but the language of the device. */
  private chosenInTheOnlyList(said: string): string | null {
    const [field, ...others] = this.fields();
    if (!field || field.kind !== 'list' || others.length > 0) return null;
    const found = findNames(said, this.optionsOf(field));
    return found.length === 1 ? this.inField(field, said, said) : null;
  }

  /** "Стисло" is enough for "Стисло, без вступних пояснень": one of several has to be chosen anyway. */
  private optionBegun(said: string): HTMLInputElement | null {
    const begun = this.boxes().filter(
      (box) =>
        box.type === 'radio' && `${normalizeTranscript(nameOf(box))} `.startsWith(`${said} `),
    );
    return begun.length === 1 && said.length >= SHORTEST_START ? begun[0] : null;
  }

  private boxes(): HTMLInputElement[] {
    return this.fields()
      .filter((f) => f.kind === 'choices' || f.kind === 'check')
      .flatMap((f) => f.elements as HTMLInputElement[]);
  }

  private set(input: HTMLInputElement, on: boolean, value: string): string {
    if (input.checked !== on) {
      this.narrator.handle(input);
      input.click();
      if (input.checked === on) this.accepted.next();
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
      const pressed = this.pressHere(said);
      if (pressed !== null) return pressed;
      const all = buttonsOf(this.document, 'area');
      const names = all.map((b) => b.name);
      const button = all[closestName(said, names, LIKE_A_NAME)];
      return button ? this.suggest(button) : this.t('noButton', { said });
    }
    const choices = found.map((button) => ({
      name: button.name,
      element: button.element,
      take: () =>
        button.element.matches(FINAL) &&
        !(this.isAnswerToWarning(button) && normalizeTranscript(button.name) === said)
          ? this.makeSure(button)
          : this.press(button),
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

  /** The name was heard not quite right. */
  private suggest(button: Button): string {
    if (button.element.matches(FINAL)) {
      return this.makeSure(button);
    }
    this.end();
    this.choices = [{ ...button, take: () => this.press(button) }];
    return this.t('confirm', { name: button.name });
  }

  /** Even the full name may have been misheard, and what this button does cannot be taken back. */
  private makeSure(button: Button): string {
    if (isUnavailable(button.element)) {
      return this.t('unavailable', { name: button.name });
    }
    this.end();
    this.unwarned = null;
    this.choices = [{ ...button, take: () => this.press(button) }];
    const warning = button.element.getAttribute('aria-describedby');
    const description = warning && this.document.getElementById(warning)?.textContent;
    if (!description) return this.t('sure', { name: button.name });
    const title = workingArea(this.document).querySelector('h1')?.textContent?.trim() ?? '';
    return sentence(title, description.trim(), this.t('confirmWarning'));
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
    if (!needsKey) this.accepted.next();
    if (element instanceof HTMLInputElement && element.matches(BOXES)) {
      return this.t(element.checked ? 'chosen' : 'unchosen', { value: name });
    }
    // Such a link changes nothing on the screen, so nothing else would answer.
    const link = element.matches('a[href]:not([target], [download])');
    if (link && element.getAttribute('href') === this.router.url) {
      return this.i18n.translate('voice.alreadyHere', { page: name });
    }
    // An in-app link leads to a page that announces its own title and first action.
    if (this.narrator.on() && link) return '';
    return needsKey ? this.t('keyboardOnly') : this.t('pressing', { name });
  }

  private whatIsHere(): string {
    const fields = this.fields().map((f) => f.name);
    const buttons = buttonsOf(this.document, 'area').map((b) => b.name);
    return [
      this.t('here', { page: this.title() }),
      fields.length > 0 ? this.t('fields', { names: fields.join(', ') }) : '',
      buttons.length > 0 ? this.t('buttons', { names: buttons.join(', ') }) : '',
    ]
      .filter(Boolean)
      .join(' ');
  }

  /** The name of the page without the name of the site, which the person knows. */
  private title(): string {
    return this.document.title.split(' — ')[0];
  }

  /** The keyboard and the voice may be used together; and a page may drop the field. */
  private follow(): void {
    const field = this.current();
    if (!field) {
      return;
    }
    const focused = this.document.activeElement;
    const moved = this.fields().find((f) => f.elements.some((e) => e === focused));
    if (moved && hasOwnVoice(moved)) {
      // The page itself takes the words for this one, without a command first.
      this.end();
    } else if (moved && moved.elements[0] !== field.elements[0]) {
      this.current.set(moved);
      this.history = [];
    } else if (!field.elements[0].isConnected) {
      this.end();
    }
  }

  /** What is in the field, a password too: it is never said as it is. */
  private contentOf(field: Field): string {
    return field.kind === 'password'
      ? (field.elements[0] as HTMLInputElement).value
      : this.valueOf(field);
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

  private readBack(field: Field, value: string): string {
    if (field.kind === 'password' && value) {
      return this.t('passwordLength', { count: value.length });
    }
    return field.kind === 'email' && value ? this.spell(value) : value;
  }

  private spell(value: string): string {
    const names = signNames(this.i18n.translateObject('narrator.characters'));
    return (
      [...value]
        .map((c) => {
          const name = names.get(c) ?? c;
          return /\p{Lu}/u.test(c) ? this.t('capitalLetter', { letter: name }) : name;
        })
        .join(', ') || this.t('empty')
    );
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
    const text = this.i18n.translate(`dictation.${key}`, params);
    return withoutDoubleMarks(text).replace(/([.!?…:])\.(?=\s|$)/g, '$1');
  }
}

/** Fields that are filled by dictating. */
const isWritten = (field: Field) =>
  field.kind === 'text' || field.kind === 'email' || field.kind === 'password';

/** Every word of the name was said, though maybe with another ending. */
function isWhole(said: string, name: string): boolean {
  // "Показати ще, лишилося: 8" is called by its first words.
  const [first] = name.split(/[,:] | \(/);
  const isFirst = first.includes(' ') && normalizeTranscript(first) === normalizeTranscript(said);
  return isFirst || findNames(name, [said]).length > 0;
}

/** "Оплатити 15,00 USD" is called by what it does. */
function actionOf(name: string): string {
  return name.replace(/\s+\d.*$/u, '');
}

/** What is said there is understood by the page, not written down as it is. */
function hasOwnVoice(field: Field): boolean {
  return field.elements[0].matches(OWN_VOICE);
}
