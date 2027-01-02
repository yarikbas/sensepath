import { Injectable, inject } from '@angular/core';
import { Zip, ZipDeflate, ZipPassThrough, strToU8 } from 'fflate';
import { CatalogApi } from './catalog-api';
import { AnnotatedImage, Dataset, PhotoCredit } from './catalog.models';

/** `sensepath.json`: what COCO has no place for. */
export interface DatasetPassport {
  format: 'sensepath-dataset';
  version: 1;
  kind: 'training' | 'personal';
  name: string;
  description: string | null;
  classes: { key: string; name: string }[];
  /** Whom to name for a photo, by its file name; people read the same in `CREDITS.txt`. */
  credits: Record<string, PhotoCredit>;
}

type Photo = Pick<AnnotatedImage, 'id' | 'downloadUrl' | 'width' | 'height' | 'boxes' | 'credit'>;

const EXTENSIONS: Record<string, string> = { 'image/png': 'png', 'image/webp': 'webp' };

/**
 * A dataset or a personal item as one ZIP: cleaned photos, boxes in the COCO layout that CVAT and other tools open,
 * and `sensepath.json` to bring it back here. It is put together in the browser, because photos go straight between
 * the browser and the storage and never through our services.
 */
@Injectable({ providedIn: 'root' })
export class DatasetExport {
  private readonly api = inject(CatalogApi);

  /** @returns `null` when `stop` was signalled. */
  async zip(
    dataset: Dataset,
    progress: (done: number, total: number) => void,
    stop: AbortSignal,
  ): Promise<Blob | null> {
    const photos = await this.photos(dataset);
    let links = linksOf(photos);
    const parts: Uint8Array<ArrayBuffer>[] = [];
    const zip = new Zip((error, piece) => {
      if (error) {
        throw error;
      }
      parts.push(piece as Uint8Array<ArrayBuffer>);
    });

    const names: string[] = [];
    for (const [index, { id }] of photos.entries()) {
      if (stop.aborted) {
        return null;
      }
      let file: Blob;
      try {
        file = await this.download(links, id);
      } catch {
        // Links live for minutes, a large dataset on a slow connection takes longer. Only the links are taken from
        // the new list: photos may have come or gone since.
        links = linksOf(await this.photos(dataset));
        file = await this.download(links, id);
      }
      const name = `${String(index + 1).padStart(4, '0')}.${EXTENSIONS[file.type] ?? 'jpg'}`;
      names.push(name);
      // Photos are compressed already.
      const entry = new ZipPassThrough(`images/default/${name}`);
      zip.add(entry);
      entry.push(new Uint8Array(await file.arrayBuffer()), true);
      progress(index + 1, photos.length);
    }

    addText(
      zip,
      'annotations/instances_default.json',
      JSON.stringify(coco(dataset, photos, names)),
    );
    addText(zip, 'sensepath.json', JSON.stringify(passport(dataset, photos, names), null, 2));
    const credits = photos.flatMap((p, i) => (p.credit ? [creditLine(names[i], p.credit)] : []));
    if (credits.length > 0) {
      addText(
        zip,
        'CREDITS.txt',
        `Photos by other people, changed (scaled, faces blurred):\n${credits.join('\n')}\n`,
      );
    }
    zip.end();
    return new Blob(parts, { type: 'application/zip' });
  }

  private download(links: Links, id: string): Promise<Blob> {
    const link = links.get(id);
    if (!link) {
      throw new Error(`Photo ${id} is gone`);
    }
    return this.api.downloadPhoto(link);
  }

  private async photos(dataset: Dataset): Promise<Photo[]> {
    if (dataset.kind !== 'personal') {
      return this.api.annotations(dataset.id);
    }
    const images = await this.api.listImages(dataset.id);
    return images.filter((i) => i.status === 'Processed').map((i) => ({ ...i, boxes: [] }));
  }
}

type Links = ReadonlyMap<string, string | null>;

const linksOf = (photos: Photo[]): Links => new Map(photos.map((p) => [p.id, p.downloadUrl]));

function addText(zip: Zip, name: string, text: string): void {
  const entry = new ZipDeflate(name);
  zip.add(entry);
  entry.push(strToU8(text), true);
}

function passport(dataset: Dataset, photos: Photo[], names: string[]): DatasetPassport {
  return {
    format: 'sensepath-dataset',
    version: 1,
    kind: dataset.kind === 'personal' ? 'personal' : 'training',
    name: dataset.name,
    description: dataset.description,
    classes: dataset.classes.map(({ key, name }) => ({ key, name })),
    credits: Object.fromEntries(
      photos.flatMap(({ credit }, i) => (credit ? [[names[i], credit]] : [])),
    ),
  };
}

/** Boxes in pixels from the top-left corner: https://cocodataset.org/#format-data. */
function coco(dataset: Dataset, photos: Photo[], names: string[]): object {
  const category = new Map(dataset.classes.map((c, i) => [c.id, i + 1]));
  const boxes = photos.flatMap((photo, i) =>
    photo.boxes.map((b) => {
      const [width, height] = [photo.width ?? 0, photo.height ?? 0];
      const bbox = [b.x * width, b.y * height, b.width * width, b.height * height].map(round);
      return {
        image_id: i + 1,
        category_id: category.get(b.classId),
        bbox,
        area: round(bbox[2] * bbox[3]),
        iscrowd: 0,
      };
    }),
  );
  return {
    images: photos.map(({ width, height }, i) => ({
      id: i + 1,
      file_name: names[i],
      width,
      height,
    })),
    categories: dataset.classes.map((c, i) => ({ id: i + 1, name: c.key })),
    annotations: boxes.map((b, i) => ({ id: i + 1, ...b })),
  };
}

const round = (value: number): number => Math.round(value * 100) / 100;

function creditLine(file: string, c: PhotoCredit): string {
  return `${file}: ${c.author ?? 'unknown author'}, ${c.page}, ${c.source}, ${c.license} (${c.licenseUrl})`;
}
