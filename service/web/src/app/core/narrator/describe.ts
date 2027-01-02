import {
  computeAccessibleDescription,
  computeAccessibleName,
  getRole,
} from 'dom-accessibility-api';
import { spokenName } from './name';
import { squeeze } from './narrator';

/** Translates a key under `narrator.` of the language file. */
export type Words = (key: string, params?: Record<string, unknown>) => string;

const NAMED_ROLES = [
  'button',
  'link',
  'checkbox',
  'radio',
  'combobox',
  'listbox',
  'slider',
  'spinbutton',
  'textbox',
  'searchbox',
  'progressbar',
  'heading',
  'img',
];
const GROUPS = 'dialog, [role=dialog], [role=alertdialog], fieldset, [role=group], nav';
const DIALOGS = 'dialog, [role=dialog], [role=alertdialog]';

/** A password is one also while the person looks at it, and nobody else may hear it. */
export function isPassword(el: Element): el is HTMLInputElement {
  return el.matches('input:is([type=password], [autocomplete$=password])');
}

/** What a screen reader would say about a control: name, kind, value, state and hint. */
export function describe(el: Element, words: Words): string {
  const isSecret = isPassword(el);
  const role = isSecret ? 'password' : el.matches('a[href]') ? 'button' : (getRole(el) ?? '');
  // A paragraph has no name, so its text is said. A status is read as a message anyway.
  const name = squeeze(
    spokenName(el) || (el.matches('p:not([role])') ? (el.textContent ?? '') : ''),
  );
  const value = valueOf(el, words);
  const parts = [
    role === 'button' && name ? words('namedButton', { name }) : name,
    role === 'button' && name
      ? ''
      : isSecret || NAMED_ROLES.includes(role)
        ? words(`role.${role}`)
        : '',
    // The label of a slider often shows its value already.
    el.matches('[type=range]') && name.includes(value) ? '' : value,
    el.getAttribute('aria-current') === 'page' ? words('currentPage') : '',
    el.getAttribute('aria-pressed') === 'true' ? words('pressed') : '',
    openState(el, words),
    (el as HTMLInputElement).required || el.getAttribute('aria-required') === 'true'
      ? words('required')
      : '',
    el.getAttribute('aria-invalid') === 'true' ? words('invalid') : '',
    (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true'
      ? words('disabled')
      : '',
  ];
  return sentence(parts.filter(Boolean).join(', '), squeeze(computeAccessibleDescription(el)));
}

/** Whether a question, a list or a section is open; empty for a control that holds none. */
export function openState(el: Element, words: Words): string {
  const state = el.matches('summary')
    ? String((el.parentElement as HTMLDetailsElement).open)
    : el.getAttribute('aria-expanded');
  return state === null ? '' : words(state === 'true' ? 'expanded' : 'collapsed');
}

/** The part that changes while the person works with the control. */
export function valueOf(el: Element, words: Words): string {
  if (isPassword(el)) {
    return el.value ? words('hiddenValue', { count: el.value.length }) : words('empty');
  }
  if (el instanceof HTMLInputElement) {
    switch (el.type) {
      case 'checkbox':
        return words(el.checked ? 'checked' : 'unchecked');
      case 'radio':
        return words(el.checked ? 'chosen' : 'notChosen');
      case 'range':
        return el.getAttribute('aria-valuetext') ?? el.value;
      case 'button':
      case 'submit':
      case 'file':
        return '';
      default:
        return el.value || words('empty');
    }
  }
  if (el instanceof HTMLTextAreaElement) {
    return el.value || words('empty');
  }
  if (el instanceof HTMLSelectElement) {
    return squeeze(el.selectedOptions[0]?.text ?? '') || words('empty');
  }
  if (el instanceof HTMLProgressElement) {
    return `${Math.round(el.position * 100)}%`;
  }
  return '';
}

/** Dialogs, groups of fields and menus around an element, the outer one first. */
export function groupsOf(el: Element): Element[] {
  const groups: Element[] = [];
  for (let g = el.closest(GROUPS); g; g = g.parentElement?.closest(GROUPS) ?? null) {
    groups.unshift(g);
  }
  return groups;
}

/** Said on the way into a group. The question of a dialog is said in full. */
export function describeGroup(group: Element): string {
  const name = squeeze(computeAccessibleName(group));
  return sentence(name, group.matches(DIALOGS) ? squeeze(computeAccessibleDescription(group)) : '');
}

/** "Мова: українська", but "Що сталося? Мовчить": a question already has its mark. */
export function labelled(name: string, value: string): string {
  return withoutDoubleMarks(`${name}: ${value}`);
}

/** The name in a translated "{{name}}: {{value}}" may end with a mark of its own. */
export function withoutDoubleMarks(text: string): string {
  return text.replace(/([.!?…]):(?=\s)/g, '$1');
}

/** Joins phrases into sentences, so that the voice makes a pause between them. */
export function sentence(...phrases: string[]): string {
  return phrases
    .filter(Boolean)
    .map((p) => (/[.!?…:]$/.test(p) ? p : `${p}.`))
    .join(' ');
}

/** Names of signs, e.g. "." → "крапка". The language file has them the other way round: a key cannot be a dot. */
export function signNames(signs: Record<string, string>): Map<string, string> {
  return new Map(Object.entries(signs).map(([name, sign]) => [sign, name]));
}
