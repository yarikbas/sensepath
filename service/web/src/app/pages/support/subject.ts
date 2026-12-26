import { MAX_SUBJECT } from '../../core/support/support.models';

/** Long enough to tell one request from another in a list. */
const ENOUGH = 70;

/** The first sentence of what the person has written: nobody has to think of a title. */
export function subjectOf(text: string): string {
  const first = /^.*?(?:[.!?…](?=\s|$)|$)/m.exec(text.trim())![0].replace(/\s+/g, ' ').trim();
  if (first.length <= ENOUGH) {
    return first.replace(/\.$/, '');
  }
  const cut = first.slice(0, ENOUGH);
  const words = cut.includes(' ') ? cut.slice(0, cut.lastIndexOf(' ')) : cut;
  return `${words.replace(/[\s,;:–-]+$/, '')}…`.slice(0, MAX_SUBJECT);
}
