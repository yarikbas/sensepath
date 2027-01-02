import { computeAccessibleName } from 'dom-accessibility-api';

const PRESSED = 'button, a[href], [role=button]';
const NAMED = '[aria-label], [aria-labelledby]';

/**
 * The accessible name, with a pause between its lines: a whole card may be one link, and its title, date and
 * text would otherwise be one long sentence.
 */
export function spokenName(el: Element): string {
  const name = computeAccessibleName(el);
  if (!el.matches(PRESSED) || el.matches(NAMED) || el.querySelector(`${NAMED}, img, input`)) {
    return name;
  }
  const lines = linesOf(el).filter(Boolean);
  return lines.length < 2
    ? name
    : lines
        .map((line, i) => (i === lines.length - 1 || /[.!?…:;,]$/.test(line) ? line : `${line}.`))
        .join(' ');
}

function linesOf(el: Element): string[] {
  const lines = [''];
  for (const node of el.childNodes) {
    if (node instanceof Text) {
      lines[lines.length - 1] += node.data;
    } else if (node instanceof Element && isHeard(node)) {
      const inside = linesOf(node);
      if (isLine(node)) {
        lines.push(...inside, '');
      } else {
        lines[lines.length - 1] += inside.join(' ');
      }
    }
  }
  return lines.map((line) => line.replace(/\s+/g, ' ').trim());
}

function isHeard(el: Element): boolean {
  const { display, visibility } = getComputedStyle(el);
  return (
    !el.matches('[hidden], [aria-hidden=true]') && display !== 'none' && visibility !== 'hidden'
  );
}

function isLine(el: Element): boolean {
  return !/^(inline|contents)/.test(getComputedStyle(el).display);
}
