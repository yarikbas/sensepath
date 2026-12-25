/** Shorter phrases have too many neighbours: "де я" and "ой я". */
const SHORTEST = 8;
/** One wrong letter out of so many is forgiven. */
const LETTERS_FOR_A_MISTAKE = 5;

/** Two phrases that differ in a few letters; spaces do not count: "filling the form", "fill in the form". */
export function soundsLike(said: string, phrase: string): boolean {
  const [a, b] = [said, phrase].map((text) => text.replaceAll(' ', ''));
  return (
    b.length >= SHORTEST && letterDistance(a, b) <= Math.floor(b.length / LETTERS_FOR_A_MISTAKE)
  );
}

/** How many letters have to be added, removed or changed to get one text from the other. */
export function letterDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const changed = row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      next.push(Math.min(changed, row[j] + 1, next[j - 1] + 1));
    }
    row = next;
  }
  return row[b.length];
}
