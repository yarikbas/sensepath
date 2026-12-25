import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  DestroyRef,
  InjectionToken,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { keepsOnlyItems } from '../../core/auth/access';
import { AuthService } from '../../core/auth/auth.service';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { DatasetExport } from '../../core/catalog/dataset-export';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';
import {
  ENOUGH_PERSONAL_PHOTOS,
  MIN_PERSONAL_PHOTOS,
  Dataset,
  IMAGE_TYPES,
  ImageItem,
  LabelingState,
  MAX_IMAGE_BYTES,
} from '../../core/catalog/catalog.models';
import { More, Paged } from '../../core/screens/more';
import { Overview, Part, Parts } from '../../core/screens/parts';
import { SITE_HOST, isTeamOnly, submitProblem } from '../../core/catalog/labeling-tool';
import { ChosenModel, DeviceModel } from '../../core/devices/device-model';
import { kindFit } from '../../core/devices/own-items';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { News } from '../../core/news/news.service';
import { PHOTO_CHECK, PhotoFlaw } from '../../core/photos/photo-check';
import { Confirm } from '../../core/ui/confirm';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { SAVE_FILE, fileSlug } from '../../core/ui/save-file';
import { PhotoConsentPanel } from '../photo-consent/photo-consent';

/** How often the list is refreshed while photos are being cleaned. */
export const IMAGE_POLL_MS = new InjectionToken<number>('IMAGE_POLL_MS', {
  factory: () => 3000,
});

interface Message {
  key: string;
  params?: Record<string, unknown>;
}

/** One dataset: details, classes, photos and photo upload (`/datasets/:id`). */
@Component({
  selector: 'app-dataset-page',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    TranslocoPipe,
    LocalDatePipe,
    PhotoConsentPanel,
    More,
    Overview,
    Part,
    Parts,
  ],
  templateUrl: './dataset.page.html',
  styleUrl: './dataset.page.scss',
})
export class DatasetPage implements OnInit {
  private readonly api = inject(CatalogApi);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);
  private readonly pollMs = inject(IMAGE_POLL_MS);
  private readonly siteHost = inject(SITE_HOST);
  private readonly confirm = inject(Confirm);
  private readonly news = inject(News);
  private readonly exporter = inject(DatasetExport);
  private readonly saveFile = inject(SAVE_FILE);
  /** Signalled when the page is left: nobody waits for the archive any more. */
  private readonly leaving = new AbortController();
  private readonly photoCheck = inject(PHOTO_CHECK);
  private readonly focus = injectFocusAfterRender();
  /** Photos sent or found waiting on this page whose cleaning has not been reported yet. */
  private readonly unreported = new Set<string>();
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;

  protected readonly exporting = signal(false);
  protected readonly exportStatus = signal<Message | null>(null);

  readonly id = input.required<string>();

  protected readonly accept = IMAGE_TYPES.join(',');
  protected readonly dataset = signal<Dataset | null>(null);
  protected readonly images = signal<ImageItem[]>([]);
  protected readonly editable = computed(() => this.dataset()?.status === 'Draft');

  protected readonly loadError = signal<string | null>(null);
  protected readonly status = signal<Message | null>(null);
  protected readonly problems = signal<string[]>([]);
  /** What is wrong with photos that were sent all the same; a blind person cannot see it. */
  protected readonly hints = signal<{ name: string; flaw: PhotoFlaw }[]>([]);
  protected readonly uploading = signal(false);
  /** When the person agreed to the processing of their photos; without it catalog refuses uploads. */
  protected readonly consentAt = signal<string | null>(null);
  protected readonly hasCleanPhotos = computed(() =>
    this.images().some((i) => i.status === 'Processed'),
  );
  protected readonly labeling = signal<LabelingState | null>(null);
  protected readonly labelingBusy = signal(false);
  protected readonly labelingError = signal<Message | null>(null);
  protected readonly minPersonalPhotos = MIN_PERSONAL_PHOTOS;
  private readonly auth = inject(AuthService);
  protected readonly isAdmin = this.auth.hasAnyRole(['admin']);
  protected readonly itemsOnly = keepsOnlyItems(this.auth);
  protected readonly personal = computed(() => this.dataset()?.kind === 'personal');
  /** The own item of a person with a device is shown one thing at a time. */
  protected readonly simple = computed(() => this.personal() && this.itemsOnly);
  protected readonly photos = new Paged(this.images);
  protected readonly shownImages = computed(() =>
    this.simple() ? this.photos.shown() : this.images(),
  );
  private readonly different = computed(
    () => this.images().filter((i) => i.status === 'Processed' && !i.duplicateOf).length,
  );
  /** The item can be ready, so for its owner that is the next step and not more photos. */
  protected readonly enough = computed(
    () => this.simple() && this.different() >= MIN_PERSONAL_PHOTOS,
  );
  /** Where it is said what comes now: heard with the title, which gets the focus. */
  protected readonly readyId = computed(() =>
    this.dataset()?.status === 'Ready' ? 'personal-state' : null,
  );
  /** How many different photos the item has, if it can be ready but more would help; otherwise null. */
  protected readonly fewPhotos = computed(() => {
    const count = this.different();
    return count >= MIN_PERSONAL_PHOTOS && count < ENOUGH_PERSONAL_PHOTOS ? count : null;
  });
  private readonly device = inject(DeviceModel);
  private readonly chosen = signal<ChosenModel | null>(null);
  /** Whether the device can recognise a personal item at all; null while that is not known. */
  protected readonly fit = computed(() => {
    const chosen = this.chosen();
    const kind = this.dataset()?.classes[0];
    return chosen && kind ? kindFit(kind.key, chosen) : null;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.leaving.abort();
      clearTimeout(this.pollTimer);
    });
  }

  protected isTeamOnly(labelingUrl: string): boolean {
    return isTeamOnly(labelingUrl, this.siteHost);
  }

  async ngOnInit(): Promise<void> {
    try {
      const [dataset, images, consentAt] = await Promise.all([
        this.api.getDataset(this.id()),
        this.api.listImages(this.id()),
        this.api.photoConsent(),
      ]);
      this.consentAt.set(consentAt);
      this.dataset.set(dataset);
      this.showImages(images);
      if (this.personal() && this.itemsOnly) {
        // The photos are useful without it, so a failure is not shown.
        this.chosen.set(await this.device.load().catch(() => null));
      }
      if (dataset.status === 'Labeling') {
        await this.refreshLabeling();
      }
    } catch (e) {
      this.loadError.set(catalogErrorKey(e));
    }
  }

  protected consentGiven(at: string | null): void {
    this.consentAt.set(at);
    this.status.set({ key: 'consent.saved' });
    // The pressed button is gone: continue from the one that took its place.
    this.focus('.add-photos');
  }

  /** The button stays focusable while photos are sent, so it still gets clicks. */
  protected pickPhotos(input: HTMLInputElement): void {
    if (!this.uploading()) {
      input.click();
    }
  }

  /**
   * Files are sent one at a time: simple to follow for a screen reader ("2 of 5") and gentle on
   * a slow connection. Files the catalog would refuse anyway are skipped before any request.
   */
  protected async upload(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const files = [...(input.files ?? [])];
    if (files.length === 0) {
      return;
    }
    this.problems.set([]);
    this.hints.set([]);
    this.uploading.set(true);
    const problems: string[] = [];
    const hints: { name: string; flaw: PhotoFlaw }[] = [];
    let done = 0;
    for (const [index, file] of files.entries()) {
      this.status.set({
        key: 'dataset.uploading',
        params: { done: index + 1, total: files.length },
      });
      const refusal = this.refusal(file);
      if (refusal) {
        problems.push(this.failure(file, refusal));
        continue;
      }
      try {
        const sent = await this.api.uploadImage(this.id(), file);
        this.unreported.add(sent.id);
        done++;
        const flaw = await this.photoCheck.check(file);
        if (flaw) {
          hints.push({ name: file.name, flaw });
        }
      } catch (e) {
        problems.push(this.failure(file, catalogErrorKey(e)));
      }
    }
    input.value = '';
    this.problems.set(problems);
    this.hints.set(hints);
    this.status.set({ key: 'dataset.uploaded', params: { count: done } });
    this.uploading.set(false);
    if (done > 0) {
      // Fresh list: it carries the signed download links of the new photos.
      this.showImages(await this.api.listImages(this.id()));
    }
  }

  protected async deletePhoto(image: ImageItem): Promise<void> {
    const sure = await this.confirm.ask({
      title: 'dataset.confirmDeletePhoto',
      text: 'common.cannotUndo',
      action: 'dataset.confirm',
      params: { name: this.photoName(image) },
    });
    if (!sure) {
      return;
    }
    try {
      await this.api.deleteImage(this.id(), image.id);
      const all = this.images();
      const index = all.findIndex((i) => i.id === image.id);
      const neighbour = all[index + 1] ?? all[index - 1];
      this.focus(neighbour ? `[data-photo="${neighbour.id}"] .delete-photo` : '.photos-title');
      this.images.update((all) => all.filter((i) => i.id !== image.id));
      this.status.set({ key: 'dataset.photoDeleted' });
    } catch (e) {
      this.problems.set([this.i18n.translate(catalogErrorKey(e))]);
    }
  }

  /** The archive is put together here from the photos in the storage, so it takes a while. */
  protected async exportDataset(dataset: Dataset): Promise<void> {
    if (this.exporting()) {
      return;
    }
    this.exporting.set(true);
    this.exportStatus.set({ key: 'export.started' });
    let said = 0;
    // A screen reader reads every change, so only each quarter is told.
    const progress = (done: number, total: number) => {
      const quarter = Math.floor((done / total) * 4);
      if (quarter > said && quarter < 4) {
        said = quarter;
        this.exportStatus.set({ key: 'export.progress', params: { done, total } });
      }
    };
    try {
      const zip = await this.exporter.zip(dataset, progress, this.leaving.signal);
      if (zip) {
        this.saveFile(zip, `sensepath-${fileSlug(dataset.name) || 'dataset'}.zip`);
        this.exportStatus.set({ key: 'export.done' });
      }
    } catch {
      this.exportStatus.set({ key: 'export.failed' });
    } finally {
      this.exporting.set(false);
    }
  }

  protected async deleteDataset(): Promise<void> {
    const sure = await this.confirm.ask({
      title: this.personal() ? 'dataset.confirmDeletePersonalTitle' : 'dataset.confirmDeleteTitle',
      text: this.personal() ? 'dataset.confirmDeletePersonal' : 'dataset.confirmDelete',
      action: 'dataset.confirm',
      params: { name: this.dataset()?.name },
    });
    if (!sure) {
      return;
    }
    try {
      await this.api.deleteDataset(this.id());
      await this.router.navigate(['/datasets']);
    } catch (e) {
      this.problems.set([this.i18n.translate(catalogErrorKey(e))]);
    }
  }

  protected async startLabeling(): Promise<void> {
    if (this.labelingBusy()) {
      return;
    }
    const sure = await this.confirm.ask({
      title: 'labeling.confirmTitle',
      text: 'labeling.confirmText',
      action: 'labeling.start',
      params: { name: this.dataset()?.name },
    });
    if (!sure) {
      return;
    }
    this.labelingError.set(null);
    this.labelingBusy.set(true);
    try {
      this.labeling.set(await this.api.startLabeling(this.id()));
      this.dataset.update((d) => (d ? { ...d, status: 'Labeling' } : d));
      this.focus('#labeling-title');
    } catch (e) {
      this.labelingError.set({ key: catalogErrorKey(e) });
    } finally {
      this.labelingBusy.set(false);
    }
  }

  /** Copies the labels to catalog; while photos are left, says how many are done. */
  protected async markPersonalReady(): Promise<void> {
    await this.changePersonal(() => this.api.markPersonalReady(this.id()));
  }

  protected async reopenPersonal(): Promise<void> {
    await this.changePersonal(() => this.api.reopenPersonal(this.id()));
  }

  private async changePersonal(call: () => Promise<Dataset>): Promise<void> {
    if (this.labelingBusy()) {
      return;
    }
    this.labelingError.set(null);
    this.labelingBusy.set(true);
    try {
      this.dataset.set(await call());
      // What was said about the photos belongs to the step before.
      this.status.set(null);
      this.hints.set([]);
      this.problems.set([]);
      this.focus('#personal-title');
    } catch (e) {
      this.labelingError.set({ key: catalogErrorKey(e) });
    } finally {
      this.labelingBusy.set(false);
    }
  }

  protected async submitLabeling(): Promise<void> {
    if (this.labelingBusy()) {
      return;
    }
    this.labelingError.set(null);
    this.labelingBusy.set(true);
    try {
      await this.api.submitLabeling(this.id());
      this.dataset.update((d) => (d ? { ...d, status: 'InReview', reviewNote: null } : d));
      this.focus('#labeling-title');
      void this.news.refresh();
    } catch (e) {
      const { progress, ...message } = submitProblem(e);
      this.labelingError.set(message);
      if (progress) {
        this.labeling.update((l) => (l ? { ...l, ...progress } : l));
      }
    } finally {
      this.labelingBusy.set(false);
    }
  }

  /** Progress is shown when available; the page works without it. */
  private async refreshLabeling(): Promise<void> {
    try {
      this.labeling.set(await this.api.getLabeling(this.id()));
    } catch {
      this.labeling.set(null);
    }
  }

  protected photoName(image: ImageItem): string {
    return image.fileName ?? image.id;
  }

  protected originalName(image: ImageItem): string {
    const original = this.images().find((i) => i.id === image.duplicateOf);
    return original ? this.photoName(original) : (image.duplicateOf ?? '');
  }

  /**
   * Cleaning takes a few seconds, so the list is fetched again until no photo is waiting.
   * A failed refresh is not shown: the next one simply tries again.
   */
  private showImages(images: ImageItem[]): void {
    this.images.set(images);
    clearTimeout(this.pollTimer);
    const waiting = images.filter((i) => i.status === 'Uploaded');
    waiting.forEach((i) => this.unreported.add(i.id));
    if (this.destroyed) {
      return;
    }
    if (waiting.length === 0) {
      this.reportCleaned(images);
      return;
    }
    this.pollTimer = setTimeout(async () => {
      try {
        const fresh = await this.api.listImages(this.id());
        if (!this.destroyed) {
          // A photo deleted meanwhile is still in this list, so it is asked for again.
          this.showImages(this.images() === images ? fresh : this.images());
        }
      } catch {
        if (!this.destroyed) {
          this.showImages(this.images());
        }
      }
    }, this.pollMs);
  }

  /** A blind person does not see the photos change, so the result is said once for all of them. */
  private reportCleaned(images: ImageItem[]): void {
    // While more photos are being sent, the report waits for them.
    if (this.uploading()) {
      return;
    }
    const cleaned = images.filter((i) => this.unreported.has(i.id));
    this.unreported.clear();
    if (cleaned.length === 0) {
      return;
    }
    const rejected = cleaned.filter((i) => i.status === 'Rejected');
    this.status.set({
      key: rejected.length > 0 ? 'dataset.cleanedSome' : 'dataset.cleaned',
      params: {
        fit: cleaned.length - rejected.length,
        rejected: rejected.length,
        names: rejected.map((i) => this.photoName(i)).join(', '),
      },
    });
  }

  private refusal(file: File): string | null {
    if (!IMAGE_TYPES.includes(file.type)) {
      return 'catalogErrors.UnsupportedImageType';
    }
    if (file.size > MAX_IMAGE_BYTES) {
      return 'catalogErrors.FileTooLarge';
    }
    if (file.size === 0) {
      return 'catalogErrors.EmptyFile';
    }
    return null;
  }

  private failure(file: File, reasonKey: string): string {
    return this.i18n.translate('dataset.uploadFailed', {
      name: file.name,
      reason: this.i18n.translate(reasonKey),
    });
  }
}
