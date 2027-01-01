import { Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { catalogErrorKey, checkProblem } from '../../core/catalog/catalog-errors';
import {
  Dataset,
  DatasetClass,
  IMAGE_TYPES,
  ImageItem,
  MAX_IMAGE_BYTES,
  Starter,
  StarterClass,
} from '../../core/catalog/catalog.models';
import { DatasetExport } from '../../core/catalog/dataset-export';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { News } from '../../core/news/news.service';
import { Confirm } from '../../core/ui/confirm';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { SAVE_FILE, fileSlug } from '../../core/ui/save-file';
import { IMAGE_POLL_MS } from '../../core/photos/poll';
import { PhotoConsentPanel } from '../photo-consent/photo-consent';
import { PageError } from '../../core/ui/page-error';

/** A model learns a thing from different sides and places; with fewer photos it often fails. */
export const GOOD_PHOTO_COUNT = 20;

interface Message {
  key: string;
  params?: Record<string, unknown>;
}

/** One own thing of the dataset with its photos. */
interface Thing {
  /** `null`: photos of an older dataset that do not say what is on them. */
  class: DatasetClass | null;
  photos: ImageItem[];
}

/** Helpers: one dataset with its things, their photos and the way to a model (`/datasets/:id`). */
@Component({
  selector: 'app-set-page',
  imports: [
    PageError,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    TranslocoPipe,
    LocalDatePipe,
    PhotoConsentPanel,
  ],
  templateUrl: './set.page.html',
  styleUrl: './set.page.scss',
})
export class SetPage implements OnInit {
  private readonly api = inject(CatalogApi);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);
  private readonly pollMs = inject(IMAGE_POLL_MS);
  private readonly confirm = inject(Confirm);
  private readonly news = inject(News);
  private readonly exporter = inject(DatasetExport);
  private readonly saveFile = inject(SAVE_FILE);
  private readonly focus = injectFocusAfterRender();
  /** Signalled when the page is left: nobody waits for the archive or the photos any more. */
  private readonly leaving = new AbortController();
  private pollTimer: ReturnType<typeof setTimeout> | undefined;

  readonly id = input.required<string>();

  protected readonly accept = IMAGE_TYPES.join(',');
  protected readonly goodCount = GOOD_PHOTO_COUNT;
  protected readonly dataset = signal<Dataset | null>(null);
  protected readonly images = signal<ImageItem[]>([]);
  private readonly starter = signal<Starter | null>(null);
  protected readonly consented = signal(false);

  protected readonly loadError = signal<string | null>(null);
  protected readonly status = signal<Message | null>(null);
  protected readonly problems = signal<string[]>([]);
  protected readonly error = signal<Message | null>(null);
  protected readonly busy = signal(false);
  /** The owner lets everybody use the accepted photos; only they can say so. */
  protected readonly publish = signal(false);
  protected readonly exporting = signal(false);
  /** The thing whose photos are being sent, and how many of them are done. */
  protected readonly uploading = signal<{ to: string; done: number; total: number } | null>(null);
  /** The thing over which files are being dragged. */
  protected readonly dragOver = signal<string | null>(null);

  protected readonly draft = computed(() => this.dataset()?.status === 'Draft');
  protected readonly returned = computed(() => this.draft() && !!this.dataset()?.reviewNote);

  /** Things of the catalogue, with their picture and how many photos they bring. */
  protected readonly ready = computed(() => {
    const known = new Map(this.starter()?.classes.map((c) => [c.id, c]));
    return (this.dataset()?.classes ?? [])
      .filter((c) => c.library)
      .map((c): DatasetClass & Partial<StarterClass> => ({ ...known.get(c.id), ...c }));
  });

  /** Own photos; those that came from the catalogue say nothing new. */
  private readonly ownPhotos = computed(() => this.images().filter((i) => !i.fromCatalogue));

  protected readonly things = computed((): Thing[] => {
    const photos = this.ownPhotos();
    const things: Thing[] = (this.dataset()?.classes ?? [])
      .map((c) => ({ class: c, photos: photos.filter((p) => p.classId === c.id) }))
      .filter((t) => !t.class.library || t.photos.length > 0);
    const others = photos.filter((p) => !p.classId);
    return others.length > 0 ? [...things, { class: null, photos: others }] : things;
  });

  /** At least one own thing, and none of them without a photo. */
  protected readonly canSend = computed(
    () => !this.empty() && (this.dataset()?.classes.length ?? 0) > 0 && !this.uploading(),
  );

  private readonly fit = computed(() =>
    this.ownPhotos().filter((p) => p.status === 'Processed' && p.check !== 'Refused'),
  );
  /** Somebody has to look at the photos; without them the dataset is ready at once. */
  protected readonly needsCheck = computed(() => this.fit().some((p) => p.check !== 'Accepted'));
  protected readonly checked = computed(() => {
    const photos = this.ownPhotos().filter((p) => p.status === 'Processed');
    return { done: photos.filter((p) => p.check !== 'Waiting').length, total: photos.length };
  });
  /** Own things without a photo that could be used. */
  protected readonly empty = computed(() => {
    // Photos that came with their boxes do not say which thing they show: only the server knows then.
    if (this.fit().some((p) => !p.classId)) {
      return '';
    }
    return this.things()
      .filter((t) => t.class && !t.class.library)
      .filter((t) => !t.photos.some((p) => this.fit().includes(p) || p.status === 'Uploaded'))
      .map((t) => t.class!.name)
      .join(', ');
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.leaving.abort();
      clearTimeout(this.pollTimer);
    });
  }

  async ngOnInit(): Promise<void> {
    try {
      const [dataset, images, consentAt, starter] = await Promise.all([
        this.api.getDataset(this.id()),
        this.api.listImages(this.id()),
        this.api.photoConsent(),
        // Only pictures and numbers of the catalogue.
        this.api.starter().catch(() => null),
      ]);
      this.consented.set(consentAt !== null);
      this.starter.set(starter);
      this.dataset.set(dataset);
      this.publish.set(dataset.publishesPhotos ?? false);
      this.show(images);
    } catch (e) {
      this.loadError.set(catalogErrorKey(e));
    }
  }

  protected share(part: { done: number; total: number }): number {
    return part.total ? Math.round((part.done / part.total) * 100) : 0;
  }

  protected photoName(image: ImageItem): string {
    return image.fileName ?? image.id;
  }

  protected consentGiven(): void {
    this.consented.set(true);
    this.status.set({ key: 'consent.saved' });
    this.focus('.add-photos');
  }

  protected drop(event: DragEvent, thing: DatasetClass): void {
    event.preventDefault();
    this.dragOver.set(null);
    void this.upload([...(event.dataTransfer?.files ?? [])], thing);
  }

  protected pick(input: HTMLInputElement, thing: DatasetClass): void {
    const files = [...(input.files ?? [])];
    input.value = '';
    void this.upload(files, thing);
  }

  /** One at a time: gentle on a slow connection. Files the catalog would refuse are not sent. */
  protected async upload(files: File[], thing: DatasetClass): Promise<void> {
    if (files.length === 0 || this.uploading() || !this.draft() || !this.consented()) {
      return;
    }
    this.status.set(null);
    this.problems.set([]);
    const problems: string[] = [];
    let done = 0;
    for (const [index, file] of files.entries()) {
      this.uploading.set({ to: thing.id, done: index, total: files.length });
      const refusal = refusalOf(file);
      if (refusal) {
        problems.push(this.failure(file, refusal));
        continue;
      }
      try {
        await this.api.uploadImage(this.id(), file, thing.id);
        done++;
      } catch (e) {
        problems.push(this.failure(file, catalogErrorKey(e)));
      }
    }
    this.uploading.set(null);
    this.problems.set(problems);
    this.status.set({ key: 'sets.uploaded', params: { name: thing.name, count: done } });
    if (done > 0) {
      await this.refresh();
    }
  }

  protected async deletePhoto(image: ImageItem): Promise<void> {
    const sure = await this.confirm.ask({
      title: 'dataset.confirmDeletePhoto',
      text: 'common.cannotUndo',
      action: 'dataset.confirm',
      danger: 'removes',
      params: { name: this.photoName(image) },
    });
    if (!sure) {
      return;
    }
    try {
      await this.api.deleteImage(this.id(), image.id);
      this.images.update((all) => all.filter((i) => i.id !== image.id));
      this.status.set({ key: 'dataset.photoDeleted' });
      this.focus('.photos-status');
    } catch (e) {
      this.problems.set([this.i18n.translate(catalogErrorKey(e))]);
    }
  }

  protected async send(): Promise<void> {
    await this.change(() => this.api.send(this.id(), this.publish()));
  }

  protected async reopen(): Promise<void> {
    await this.change(() => this.api.reopen(this.id()));
  }

  private async change(call: () => Promise<Dataset>): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.status.set(null);
    this.problems.set([]);
    try {
      this.dataset.set(await call());
      await this.refresh();
      this.focus('.next h2');
      void this.news.refresh();
    } catch (e) {
      this.error.set(checkProblem(e));
    } finally {
      this.busy.set(false);
    }
  }

  protected async export(dataset: Dataset): Promise<void> {
    if (this.exporting()) {
      return;
    }
    this.exporting.set(true);
    this.status.set({ key: 'export.started' });
    try {
      const zip = await this.exporter.zip(
        dataset,
        (done, total) => this.status.set({ key: 'export.progress', params: { done, total } }),
        this.leaving.signal,
      );
      if (zip) {
        this.saveFile(zip, `sensepath-${fileSlug(dataset.name) || 'dataset'}.zip`);
        this.status.set({ key: 'export.done' });
      }
    } catch {
      this.status.set({ key: 'export.failed' });
    } finally {
      this.exporting.set(false);
    }
  }

  protected async remove(dataset: Dataset): Promise<void> {
    const sure = await this.confirm.ask({
      title: 'dataset.confirmDeleteTitle',
      text: 'dataset.confirmDelete',
      action: 'dataset.confirm',
      danger: 'removes',
      params: { name: dataset.name },
    });
    if (!sure) {
      return;
    }
    try {
      await this.api.deleteDataset(this.id());
      await this.router.navigate(['/datasets']);
    } catch (e) {
      this.error.set({ key: catalogErrorKey(e) });
    }
  }

  private async refresh(): Promise<void> {
    try {
      this.show(await this.api.listImages(this.id()));
    } catch {
      this.show(this.images()); // asks again later while photos are being cleaned
    }
  }

  /** Photos are cleaned in a few seconds, so the list is asked for again until none waits. */
  private show(images: ImageItem[]): void {
    this.images.set(images);
    clearTimeout(this.pollTimer);
    if (!this.leaving.signal.aborted && images.some((i) => i.status === 'Uploaded')) {
      this.pollTimer = setTimeout(() => void this.refresh(), this.pollMs);
    }
  }

  private failure(file: File, reason: string): string {
    return this.i18n.translate('dataset.uploadFailed', {
      name: file.name,
      reason: this.i18n.translate(reason),
    });
  }
}

function refusalOf(file: File): string | null {
  if (!IMAGE_TYPES.includes(file.type)) {
    return 'catalogErrors.UnsupportedImageType';
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return 'catalogErrors.FileTooLarge';
  }
  return file.size === 0 ? 'catalogErrors.EmptyFile' : null;
}
