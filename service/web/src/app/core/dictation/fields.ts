import { isPassword } from '../narrator/describe';
import { spokenName } from '../narrator/name';
import { squeeze } from '../narrator/narrator';

export type FieldKind = 'text' | 'email' | 'number' | 'password' | 'list' | 'choices' | 'check';
export type TextField = HTMLInputElement | HTMLTextAreaElement;

/** What a person thinks of as one field: radio buttons and boxes of one group belong together. */
export interface Field {
  kind: FieldKind;
  name: string;
  elements: (TextField | HTMLSelectElement)[];
}

/** A field whose page listens for it, so nobody has to ask to write first. */
export const OWN_VOICE = '[data-own-voice]';

const NOT_FIELDS = '[type=hidden], [type=file], [type=button], [type=submit], [type=reset]';
const DIALOGS = 'dialog[open], [role=dialog], [role=alertdialog]';
const BUTTONS = 'button, a[href], [role=button], input[type=button], input[type=submit]';

/** The part of the site the person works with: an open dialog hides everything else. */
export function workingArea(document: Document): Element {
  return (
    [...document.querySelectorAll(DIALOGS)].at(-1) ??
    document.querySelector('.welcome') ??
    document.getElementById('main-content') ??
    document.body
  );
}

export function fieldsOf(root: Element): Field[] {
  const fields: Field[] = [];
  const groups = new Map<Element | string, Field>();
  for (const el of root.querySelectorAll<TextField | HTMLSelectElement>(
    `input:not(${NOT_FIELDS}), textarea, select`,
  )) {
    if (el.disabled || !isShown(el)) {
      continue;
    }
    const group = groupOf(el, root);
    const known = group && groups.get(group.key);
    if (known) {
      known.elements.push(el);
      continue;
    }
    const field: Field = group
      ? { kind: 'choices', name: nameOf(group.element), elements: [el] }
      : { kind: kindOf(el), name: nameOf(el), elements: [el] };
    if (group) {
      groups.set(group.key, field);
    }
    fields.push(field);
  }
  return fields;
}

export interface Button {
  name: string;
  element: HTMLElement;
}

/** The buttons and links of the working area, or those of the rest of the site. */
export function buttonsOf(document: Document, where: 'area' | 'rest'): Button[] {
  const area = workingArea(document);
  const all = [...document.querySelectorAll<HTMLElement>(BUTTONS)];
  return all
    .filter((b) =>
      where === 'area' ? area.contains(b) : !area.matches(DIALOGS) && !area.contains(b),
    )
    .filter(isShown)
    .map((element) => ({ element, name: nameOf(element) }))
    .filter((button) => button.name);
}

export function nameOf(el: Element): string {
  return squeeze(spokenName(el));
}

export function isUnavailable(el: Element): boolean {
  return el.matches(':disabled, [aria-disabled=true]');
}

function kindOf(el: TextField | HTMLSelectElement): FieldKind {
  if (el instanceof HTMLSelectElement) {
    return 'list';
  }
  if (isPassword(el)) {
    return 'password';
  }
  switch (el.type) {
    case 'email':
    case 'number':
      return el.type;
    case 'range':
      return 'number';
    case 'checkbox':
      return 'check';
    case 'radio':
      return 'choices';
    default:
      // Sums of money are text fields, because type=number does not take a decimal comma everywhere.
      return el.matches('[inputmode=decimal], [inputmode=numeric]') ? 'number' : 'text';
  }
}

function groupOf(el: Element, root: Element): { key: Element | string; element: Element } | null {
  if (!(el instanceof HTMLInputElement) || !['radio', 'checkbox'].includes(el.type)) {
    return null;
  }
  const box = el.closest('fieldset, [role=group], [role=radiogroup]');
  if (box && root.contains(box) && box.querySelectorAll(`input[type=${el.type}]`).length > 1) {
    return { key: box, element: box };
  }
  return el.type === 'radio' ? { key: `radio ${el.name}`, element: el } : null;
}

export function isShown(el: Element): boolean {
  return !el.closest('[hidden], [inert], [aria-hidden=true]') && (el.checkVisibility?.() ?? true);
}
