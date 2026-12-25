/** Shorter words have to be the same to the end: "кіт" is not "кінь". */
const SHORT = 4;
const LEAST = 3;
/** Ukrainian words change this many letters at the end: "парасоля", "парасолю"; "чашка", "чашок". */
const ENDING = 2;

/** Two forms of one word. Only the beginning is compared, so it works without a dictionary. */
export function sameWord(a: string, b: string): boolean {
  if (a === b) {
    return true;
  }
  const shorter = Math.min(a.length, b.length);
  let common = 0;
  while (common < shorter && a[common] === b[common]) {
    common++;
  }
  const needed = Math.max(LEAST, shorter - (shorter <= SHORT ? 0 : ENDING));
  return common >= needed && Math.abs(a.length - b.length) <= ENDING;
}
