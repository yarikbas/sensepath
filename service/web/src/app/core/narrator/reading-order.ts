import { describe, Words } from './describe';
import { squeeze } from './narrator';

const CONTROLS =
  'a[href], button, input:not([type=hidden]), select, textarea, progress, [role=button]';
const BLOCKS = 'h1, h2, h3, h4, h5, h6, p, li, dt, dd, th, td, caption, legend, pre, code, div';
/** Hints and errors of a field are said together with the field. */
const SKIPPED =
  '[data-unsaid], script, style, svg, noscript, option, .cdk-live-announcer-element, .mat-mdc-form-field-subscript-wrapper';

export interface Piece {
  element: HTMLElement;
  text: string;
  /** Can be focused and used, not only read. */
  control: boolean;
}

/** Everything a sighted person sees, in the order of the page: text by blocks, and every control. */
export function piecesOf(root: Element, words: Words): Piece[] {
  const pieces: Piece[] = [];

  const addText = (text: string, parent: HTMLElement) => {
    if (!text.trim()) {
      return;
    }
    const block = parent.closest<HTMLElement>(BLOCKS) ?? parent;
    // A box around the whole window is not the text of one of its lines.
    const isAround = block.matches('div') && block.querySelector(`${BLOCKS}, ${CONTROLS}`) !== null;
    const element = isAround ? parent : block;
    const last = pieces.at(-1);
    if (last && !last.control && last.element === element) {
      last.text += text;
    } else {
      pieces.push({ element, text, control: false });
    }
  };

  const endLine = (parent: HTMLElement) => {
    const last = pieces.at(-1);
    if (last && !last.control && last.element.contains(parent) && OPEN_END.test(last.text)) {
      last.text = `${last.text.trimEnd()}. `;
    }
  };

  const walk = (el: HTMLElement) => {
    if (isHidden(el)) {
      return;
    }
    if (el.matches(CONTROLS)) {
      pieces.push({ element: el, text: describe(el, words), control: true });
      return;
    }
    if (el instanceof HTMLImageElement) {
      if (el.alt) {
        pieces.push({ element: el, text: describe(el, words), control: false });
      }
      return;
    }
    const label = el.childElementCount === 0 ? el.getAttribute('aria-label') : null;
    if (label) {
      addText(label, el);
      return;
    }
    // Nobody sees what is inside a closed list.
    if (el instanceof HTMLDetailsElement && !el.open) {
      const summary = el.querySelector<HTMLElement>(':scope > summary');
      if (summary) walk(summary);
      return;
    }
    // The label of a field is the name of the field and is said with it.
    const isName = el instanceof HTMLLabelElement && el.control !== null;
    for (const child of el.childNodes) {
      if (child instanceof HTMLElement) {
        // Two things beside each other, such as a name and a time, are not one word.
        if (isBeside(child) && child.textContent?.trim()) endLine(el);
        walk(child);
      } else if (child.nodeType === Node.TEXT_NODE && !isName && !inFieldLabel(el)) {
        addText(child.textContent ?? '', el);
      }
    }
  };

  walk(root as HTMLElement);
  return pieces.map((p) => (p.control ? p : { ...p, text: withContext(p, words) }));
}

/** The last words have no mark that makes a pause after them. */
const OPEN_END = /[^\s.,:;!?…\u0000]\s*$/;

/** A name and a time in one row are two things, though no space stands between them. */
function isBeside(el: HTMLElement): boolean {
  return (
    !el.matches('p, li, div, h1, h2, h3, h4, h5, h6') &&
    /^(block|flex|grid)/.test(getComputedStyle(el).display)
  );
}

/** Seen but not said by the site: the name of a person, their address, the number of a step. */
const UNSAID = '[aria-hidden=true], [data-unsaid]';

/** Stands after a title until it is known whether anything follows it. */
const TITLE_END = '\u0000';

/** The text of a message as it should be said; `aria-label` spells what must be read by digits. */
export function textOf(el: Element): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parts.push(node.textContent ?? '');
    } else if (node instanceof HTMLElement && !node.matches(UNSAID)) {
      const label = node.childElementCount === 0 ? node.getAttribute('aria-label') : null;
      const before = parts.join('');
      if (isBeside(node) && node.textContent?.trim() && OPEN_END.test(before)) {
        parts.splice(0, parts.length, `${before.trimEnd()}. `);
      }
      if (label) {
        parts.push(label);
      } else {
        node.childNodes.forEach(walk);
      }
      if (node.matches('h1, h2, h3, h4, h5, h6')) {
        parts.push(TITLE_END);
      } else if (node.matches('p, li, div')) {
        parts.push(' ');
      }
    }
  };
  walk(el);
  // Without a pause the title and the text below it would be one word.
  const titles = parts.join('').split(TITLE_END).map(squeeze).filter(Boolean);
  return titles
    .map((t, i) => (i < titles.length - 1 && !/[.!?…:]$/.test(t) ? `${t}.` : t))
    .join(' ');
}

export function isHidden(el: Element): boolean {
  if (
    el.matches(SKIPPED) ||
    el.getAttribute('aria-hidden') === 'true' ||
    el.hasAttribute('inert')
  ) {
    return true;
  }
  const style = getComputedStyle(el);
  return style.display === 'none' || style.visibility === 'hidden';
}

function inFieldLabel(el: Element): boolean {
  const label = el.closest('label');
  return label !== null && label.control !== null;
}

/** A heading is named as such, and a cell of a table starts with the name of its column. */
function withContext({ element, text }: Piece, words: Words): string {
  const clean = squeeze(text);
  if (/^H[1-6]$/.test(element.tagName)) {
    return `${clean}, ${words('role.heading')}`;
  }
  if (element instanceof HTMLTableCellElement && element.tagName === 'TD') {
    const head = element.closest('table')?.tHead?.rows[0]?.cells[element.cellIndex];
    const column = head ? squeeze(head.textContent ?? '') : '';
    return column ? `${column}: ${clean}` : clean;
  }
  return clean;
}
