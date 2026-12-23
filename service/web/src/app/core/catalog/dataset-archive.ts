import { UnzipFileInfo, strFromU8, unzipSync } from 'fflate';
import { fileSlug } from '../ui/save-file';
import { DatasetPassport } from './dataset-export';
import { IMAGE_TYPES, MAX_IMAGE_BYTES, PhotoCredit } from './catalog.models';

/** The whole archive is held in the memory of the browser. */
export const MAX_ARCHIVE_BYTES = 1024 * 1024 * 1024;
export const MAX_ARCHIVE_PHOTOS = 2000;
const MAX_JSON_BYTES = 50 * 1024 * 1024;
const MAX_NAME = 100;
const MAX_KEY = 50;
const MAX_DESCRIPTION = 1000;

const TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

/** A box with the key of its class; fractions of the photo. */
export interface ArchivedBox {
  classKey: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ArchivedPhoto {
  name: string;
  boxes: ArchivedBox[];
  /** Size of the photo the boxes were drawn on, as the tool gives it. */
  drawnOn: { width: number; height: number };
  credit: PhotoCredit | null;
  /** Unpacked only when it is needed: a large archive would not fit in memory twice. */
  file(): File;
}

export interface Archive {
  kind: 'training' | 'personal';
  name: string;
  description: string | null;
  classes: { key: string; name: string }[];
  photos: ArchivedPhoto[];
}

export type ArchiveProblem = 'NotArchive' | 'TooLarge' | 'NoAnnotations' | 'NoPhotos' | 'TooMany';

export class ArchiveError extends Error {
  constructor(readonly problem: ArchiveProblem) {
    super(problem);
  }
}

interface Coco {
  images: { id: number; file_name: string; width: number; height: number }[];
  categories: { id: number; name: string }[];
  annotations: { image_id: number; category_id: number; bbox: number[] }[];
}

/**
 * Reads our own archive or any ZIP with photos and boxes in the COCO layout (CVAT, Roboflow, Label Studio).
 * Whatever is inside comes from outside, so sizes are checked before anything is unpacked.
 */
export async function openArchive(file: File): Promise<Archive> {
  if (file.size > MAX_ARCHIVE_BYTES) {
    throw new ArchiveError('TooLarge');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const infos = filesOf(bytes);
  const documents = jsonsOf(bytes, infos);
  const passport = passportOf(documents.get('sensepath.json'));
  const cocos = [...documents].flatMap(([path, value]) => {
    const coco = cocoOf(value);
    return coco ? [{ path, coco }] : [];
  });
  if (cocos.length === 0) {
    throw new ArchiveError('NoAnnotations');
  }

  const locate = locator(infos);
  const credits = passport?.credits ?? {};
  const known = passport?.classes ?? [];
  const keyOf = keyMaker(known.map((c) => c.key));
  const names = new Map<string, string>();
  const used = new Set<string>();
  const photos = new Map<string, ArchivedPhoto>();
  for (const { path: document, coco } of cocos) {
    const keys = new Map(coco.categories.map((c) => [c.id, keyOf(c.name.trim())]));
    coco.categories.forEach((c) => names.set(keys.get(c.id)!, c.name.trim().slice(0, MAX_NAME)));
    const drawn = groupBy(coco.annotations, (a) => a.image_id);
    for (const image of coco.images) {
      const path = locate(document, image.file_name);
      if (!path || photos.has(path)) {
        continue;
      }
      const name = path.slice(path.lastIndexOf('/') + 1);
      const boxes = (drawn.get(image.id) ?? []).flatMap((a) =>
        boxOf(a.bbox, image, keys.get(a.category_id)),
      );
      boxes.forEach((b) => used.add(b.classKey));
      photos.set(path, {
        name,
        boxes,
        drawnOn: { width: image.width, height: image.height },
        credit: Object.hasOwn(credits, name) ? credits[name] : null,
        file: () => unpack(bytes, path, name),
      });
    }
  }
  if (photos.size === 0) {
    throw new ArchiveError('NoPhotos');
  }
  if (photos.size > MAX_ARCHIVE_PHOTOS) {
    throw new ArchiveError('TooMany');
  }

  // Other tools list every class they know, most of them on no photo.
  const extra = [...(used.size + known.length > 0 ? used : names.keys())]
    .filter((key) => known.every((c) => c.key !== key))
    .map((key) => ({ key, name: names.get(key)! }));
  return {
    kind: passport?.kind ?? 'training',
    name: (passport?.name || file.name.replace(/\.zip$/i, '')).slice(0, MAX_NAME),
    description: passport?.description?.slice(0, MAX_DESCRIPTION) || null,
    classes: [...known, ...extra],
    photos: [...photos.values()],
  };
}

function groupBy<T, K>(items: readonly T[], keyOf: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) {
      group.push(item);
    } else {
      groups.set(key, [item]);
    }
  }
  return groups;
}

/** The list of files without unpacking any of them. */
function filesOf(bytes: Uint8Array): Map<string, UnzipFileInfo> {
  const infos = new Map<string, UnzipFileInfo>();
  try {
    unzipSync(bytes, {
      filter: (info) => {
        infos.set(info.name, info);
        return false;
      },
    });
  } catch {
    throw new ArchiveError('NotArchive');
  }
  return infos;
}

function jsonsOf(bytes: Uint8Array, infos: Map<string, UnzipFileInfo>): Map<string, unknown> {
  const wanted = [...infos.values()].filter((i) => i.name.toLowerCase().endsWith('.json'));
  if (wanted.reduce((sum, i) => sum + i.originalSize, 0) > MAX_JSON_BYTES) {
    throw new ArchiveError('TooLarge');
  }
  const documents = new Map<string, unknown>();
  for (const { name } of wanted) {
    try {
      const [text] = Object.values(unzipSync(bytes, { filter: (i) => i.name === name }));
      documents.set(name, JSON.parse(strFromU8(text)));
    } catch {
      // Not every .json has to be ours to read.
    }
  }
  return documents;
}

function unpack(bytes: Uint8Array, path: string, name: string): File {
  const found = unzipSync(bytes, {
    filter: (i) => i.name === path && i.originalSize <= MAX_IMAGE_BYTES,
  });
  if (!(path in found)) {
    throw new ArchiveError('TooLarge');
  }
  return new File([found[path] as Uint8Array<ArrayBuffer>], name, { type: typeOf(path) });
}

const typeOf = (path: string): string | undefined =>
  TYPES[path.slice(path.lastIndexOf('.') + 1).toLowerCase()];

/** Tools differ in where the photos lie: next to the JSON, in `images/`, in `images/<part>/`. */
function locator(
  infos: Map<string, UnzipFileInfo>,
): (document: string, name: string) => string | null {
  const photos = [...infos.keys()].filter((path) => IMAGE_TYPES.includes(typeOf(path) ?? ''));
  const byName = groupBy(photos, (path) => path.slice(path.lastIndexOf('/') + 1));
  return (document, name) => {
    const folder = document.slice(0, document.lastIndexOf('/') + 1);
    // CVAT: annotations/instances_train.json describes images/train/.
    const part = /instances_(.+)\.json$/i.exec(document)?.[1];
    const wanted = name.replaceAll('\\', '/').replace(/^\.?\//, '');
    const near = [`${folder}${wanted}`, wanted, `images/${part}/${wanted}`, `images/${wanted}`];
    const same = byName.get(wanted.slice(wanted.lastIndexOf('/') + 1)) ?? [];
    return near.find((path) => same.includes(path)) ?? (same.length === 1 ? same[0] : null);
  };
}

function boxOf(
  bbox: number[],
  image: { width: number; height: number },
  key: string | undefined,
): ArchivedBox[] {
  if (!key || !(image.width > 0 && image.height > 0)) {
    return [];
  }
  const inside = (value: number) => Math.min(1, Math.max(0, value));
  const x = inside(bbox[0] / image.width);
  const y = inside(bbox[1] / image.height);
  const width = inside((bbox[0] + bbox[2]) / image.width) - x;
  const height = inside((bbox[1] + bbox[3]) / image.height) - y;
  return width > 0 && height > 0 ? [{ classKey: key, x, y, width, height }] : [];
}

/** A class key for every name; names that would give the same one («A B» and «A_B») stay different classes. */
function keyMaker(known: readonly string[]): (name: string) => string {
  const keys = new Map(known.map((key) => [key, key]));
  const taken = new Set(known);
  return (name) => {
    let key = keys.get(name);
    if (!key) {
      const slug = fileSlug(name) || 'class';
      for (let n = 1; !key || taken.has(key); n++) {
        const end = n === 1 ? '' : `-${n}`;
        key = slug.slice(0, MAX_KEY - end.length).replace(/-$/, '') + end;
      }
      keys.set(name, key);
      taken.add(key);
    }
    return key;
  };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const listOf = <T>(value: unknown, fits: (item: Record<string, unknown>) => boolean): T[] | null =>
  Array.isArray(value) ? (value.filter((v) => isObject(v) && fits(v)) as T[]) : null;

function cocoOf(value: unknown): Coco | null {
  if (!isObject(value)) {
    return null;
  }
  const images = listOf<Coco['images'][number]>(
    value['images'],
    (i) => typeof i['id'] === 'number' && typeof i['file_name'] === 'string',
  );
  const categories = listOf<Coco['categories'][number]>(
    value['categories'],
    (c) => typeof c['id'] === 'number' && typeof c['name'] === 'string' && !!c['name'].trim(),
  );
  const annotations = listOf<Coco['annotations'][number]>(
    value['annotations'],
    ({ bbox }) => Array.isArray(bbox) && bbox.length === 4 && bbox.every(Number.isFinite),
  );
  return images && categories ? { images, categories, annotations: annotations ?? [] } : null;
}

const textOf = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

function passportOf(
  value: unknown,
): Pick<DatasetPassport, 'kind' | 'name' | 'description' | 'classes' | 'credits'> | null {
  if (!isObject(value) || value['format'] !== 'sensepath-dataset') {
    return null;
  }
  const classes = listOf<{ key: string; name: string }>(
    value['classes'],
    (c) => typeof c['key'] === 'string' && typeof c['name'] === 'string',
  );
  return {
    kind: value['kind'] === 'personal' ? 'personal' : 'training',
    name: textOf(value['name']),
    description: textOf(value['description']) || null,
    classes: (classes ?? []).map(({ key, name }) => ({ key, name })),
    // The catalog checks what is inside a credit.
    credits: isObject(value['credits']) ? (value['credits'] as Record<string, PhotoCredit>) : {},
  };
}
