import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, InjectionToken, inject } from '@angular/core';
import { CatalogApi } from './catalog-api';
import { catalogErrorKey } from './catalog-errors';
import { Dataset, DatasetKind } from './catalog.models';
import { Archive, ArchiveError, ArchivedPhoto } from './dataset-archive';
import { uprightBoxes } from './photo-orientation';

/** The gateway takes a limited number of requests a minute from one person. */
export const BUSY_WAIT_MS = new InjectionToken<number>('BUSY_WAIT_MS', { factory: () => 10_000 });
const BUSY_TRIES = 7;

export interface ImportResult {
  dataset: Dataset;
  added: number;
  /** Photos that did not make it, each with the reason. */
  failed: { name: string; reason: string }[];
}

/** Makes a draft of an archive: the same calls as by hand, so the same checks and the same cleaning of photos. */
@Injectable({ providedIn: 'root' })
export class DatasetImport {
  private readonly api = inject(CatalogApi);
  private readonly busyWait = inject(BUSY_WAIT_MS);

  async run(
    archive: Archive,
    kind: DatasetKind,
    progress: (done: number, total: number) => void,
    stop: AbortSignal,
  ): Promise<ImportResult> {
    const ids = await this.classes(archive);
    const dataset = await this.api.createDataset({
      name: archive.name,
      description: archive.description,
      classIds: [...ids.values()],
      kind,
    });
    const failed: ImportResult['failed'] = [];
    let added = 0;
    for (const [index, photo] of archive.photos.entries()) {
      if (stop.aborted) {
        break;
      }
      try {
        await this.add(dataset.id, photo, ids, kind);
        added++;
      } catch (e) {
        failed.push({ name: photo.name, reason: reasonOf(e) });
      }
      progress(index + 1, archive.photos.length);
    }
    return { dataset, added, failed };
  }

  /** Ids by key. A class this person already has is taken, whatever its name is. */
  private async classes({ classes }: Archive): Promise<Map<string, string>> {
    const known = new Map((await this.api.listClasses()).map((c) => [c.key, c.id]));
    const ids = new Map<string, string>();
    for (const { key, name } of classes) {
      ids.set(key, known.get(key) ?? (await this.api.createClass({ key, name })).id);
    }
    return ids;
  }

  private async add(
    datasetId: string,
    photo: ArchivedPhoto,
    ids: Map<string, string>,
    kind: DatasetKind,
  ): Promise<void> {
    const file = photo.file();
    const { id } = await this.patiently(() => this.api.uploadImage(datasetId, file));
    if (kind === 'personal' || (photo.boxes.length === 0 && !photo.credit)) {
      return;
    }
    const upright = await uprightBoxes(photo.boxes, file, photo.drawnOn);
    const boxes = upright.map(({ classKey, ...box }) => ({
      ...box,
      classId: ids.get(classKey)!,
    }));
    try {
      await this.patiently(() => this.api.saveLabels(datasetId, id, boxes, photo.credit));
    } catch (e) {
      // Without its boxes or its author the photo would look finished when it is not.
      await this.patiently(() => this.api.deleteImage(datasetId, id));
      throw e;
    }
  }

  private async patiently<T>(call: () => Promise<T>): Promise<T> {
    for (let tries = 1; ; tries++) {
      try {
        return await call();
      } catch (e) {
        if (!(e instanceof HttpErrorResponse && e.status === 429) || tries === BUSY_TRIES) {
          throw e;
        }
        await new Promise((resolve) => setTimeout(resolve, this.busyWait));
      }
    }
  }
}

/** The only thing that can be wrong with a photo before it is sent is its size. */
const reasonOf = (e: unknown): string =>
  e instanceof ArchiveError ? 'catalogErrors.FileTooLarge' : catalogErrorKey(e);
