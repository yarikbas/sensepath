import { ImageItem } from '../catalog/catalog.models';

/** The photos that are asked for, in this order. The name of the file keeps which one it is. */
export const SIDES = ['front', 'back', 'left', 'right', 'top', 'place'] as const;
export type Side = (typeof SIDES)[number];

/** Which photo shows which side; photos without a side in their name take the places that are left. */
export function photosBySide(images: readonly ImageItem[]): Map<Side, ImageItem> {
  const fit = images.filter((i) => i.status !== 'Rejected' && !i.duplicateOf);
  const found = new Map<Side, ImageItem>();
  const others: ImageItem[] = [];
  for (const image of fit) {
    const side = sideOf(image);
    if (side && !found.has(side)) {
      found.set(side, image);
    } else {
      others.push(image);
    }
  }
  for (const image of others) {
    const free = SIDES.find((side) => !found.has(side));
    if (free) {
      found.set(free, image);
    }
  }
  return found;
}

export function sideOf({ fileName }: Pick<ImageItem, 'fileName'>): Side | null {
  return SIDES.find((side) => fileName?.replace(/\.\w+$/, '') === side) ?? null;
}

/** The same photo under the name of its side. */
export function namedAfter(side: Side, photo: File): File {
  const end = /\.\w+$/.exec(photo.name)?.[0] ?? '';
  return new File([photo], `${side}${end}`, { type: photo.type });
}
