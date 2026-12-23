/** How a model did with one kind of thing on photos it did not learn from. */
export interface ItemCounts {
  label: string;
  /** Things of this kind on the photos. */
  objects: number;
  /** How many of them the model found. */
  found: number;
  /** How many times the model named this kind, rightly or not. */
  named: number;
}

/** The counts of a model in words a person can compare by ear. */
export interface PlainQuality {
  /** Of ten things: how many the model finds. */
  finds: number;
  /** Of ten names it says: how many are right; `null` when it said nothing. */
  right: number | null;
  objects: number;
  /** Too few things to believe the numbers. */
  rough: boolean;
  /** Labels, the best first and the weakest first; only those with enough proof. */
  best: string[];
  weak: string[];
}

/** Fewer things of a kind prove nothing about it. */
const ENOUGH_OF_A_KIND = 5;
const ENOUGH_IN_ALL = 50;
const GOOD = 0.8;
const WEAK = 0.6;
/** More names than this are not remembered by ear. */
const MOST_NAMES = 3;

export function share(part: number, whole: number): number {
  return whole === 0 ? 0 : part / whole;
}

export function f1Of({ objects, found, named }: Omit<ItemCounts, 'label'>): number {
  // The same as 2PR / (P + R), without dividing by zero on the way.
  return share(2 * found, objects + named);
}

export function plainQuality(items: readonly ItemCounts[]): PlainQuality {
  const objects = total(items, 'objects');
  const found = total(items, 'found');
  const named = total(items, 'named');
  const proven = items
    .filter((i) => i.objects >= ENOUGH_OF_A_KIND)
    .map((i) => ({ label: i.label, f1: f1Of(i) }))
    .sort((a, b) => b.f1 - a.f1);
  return {
    finds: outOfTen(found, objects),
    right: named === 0 ? null : outOfTen(found, named),
    objects,
    rough: objects < ENOUGH_IN_ALL,
    best: labels(proven.filter((i) => i.f1 >= GOOD)),
    weak: labels(proven.filter((i) => i.f1 < WEAK).reverse()),
  };
}

/** Never "10 of 10" for a model that makes mistakes, and never "0 of 10" for one that finds something. */
function outOfTen(part: number, whole: number): number {
  if (part === 0 || part === whole) {
    return part === 0 ? 0 : 10;
  }
  return Math.min(9, Math.max(1, Math.round((part / whole) * 10)));
}

function total(items: readonly ItemCounts[], key: 'objects' | 'found' | 'named'): number {
  return items.reduce((sum, i) => sum + i[key], 0);
}

function labels(items: readonly { label: string }[]): string[] {
  return items.slice(0, MOST_NAMES).map((i) => i.label);
}
