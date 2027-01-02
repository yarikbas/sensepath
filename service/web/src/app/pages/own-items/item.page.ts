import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';
import {
  Dataset,
  IMAGE_TYPES,
  ImageItem,
  MAX_IMAGE_BYTES,
  MIN_PERSONAL_PHOTOS,
} from '../../core/catalog/catalog.models';
import { ConfigurationDraft } from '../../core/configurations/draft';
import { UnsavedChanges } from '../../core/configurations/unsaved';
import { DevicesApi } from '../../core/devices/devices-api';
import { devicesErrorKey } from '../../core/devices/devices-errors';
import { Configuration } from '../../core/devices/devices.models';
import { PHOTO_CHECK, PhotoFlaw } from '../../core/photos/photo-check';
import { SIDES, Side, namedAfter, photosBySide, sideOf } from '../../core/photos/sides';
import { More, Paged } from '../../core/screens/more';
import { Overview, Part, Parts } from '../../core/screens/parts';
import { Thing } from '../../core/things/things';
import { Confirm } from '../../core/ui/confirm';
import { Flash } from '../../core/ui/flash';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { Icon } from '../../core/ui/icon';
import { IMAGE_POLL_MS, PHOTO_WAIT_MS } from '../../core/photos/poll';
import { PhotoConsentPanel } from '../photo-consent/photo-consent';
import { PageError } from '../../core/ui/page-error';

/** A photo that is better taken again; the person decides. */
interface Doubtful {
  photo: File;
  flaw: PhotoFlaw;
  /** Chosen together with it and not looked at yet. */
  rest: readonly File[];
}

/** An own thing: its photos one side after another, and where it goes then (`/items/:id`). */
@Component({
  selector: 'app-item-page',
  imports: [
    PageError,
    NgTemplateOutlet,
    Icon,
    MatButtonModule,
    More,
    Overview,
    Part,
    Parts,
    PhotoConsentPanel,
    RouterLink,
    TranslocoPipe,
  ],
  templateUrl: './item.page.html',
  styleUrl: '../configurations/things.scss',
})
export class ItemPage implements OnInit {
  private readonly api = inject(CatalogApi);
  private readonly devices = inject(DevicesApi);
  private readonly draft = inject(ConfigurationDraft);
  private readonly unsaved = inject(UnsavedChanges);
  private readonly photoCheck = inject(PHOTO_CHECK);
  private readonly pollMs = inject(IMAGE_POLL_MS);
  private readonly waitMs = inject(PHOTO_WAIT_MS);
  private readonly confirm = inject(Confirm);
  private readonly flash = inject(Flash);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);
  private readonly focus = injectFocusAfterRender();

  readonly id = input.required<string>();
  /** The configuration it was made for: `draft` or an id. */
  readonly for = input<string>();

  protected readonly accept = IMAGE_TYPES.join(',');
  protected readonly count = SIDES.length;
  protected readonly item = signal<Dataset | null>(null);
  private readonly images = signal<readonly ImageItem[]>([]);
  protected readonly consent = signal<string | null>(null);
  /** Class keys that some model knows; null while that is not known. */
  private readonly known = signal<ReadonlySet<string> | null>(null);
  protected readonly configurations = signal<readonly Configuration[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  /** What has just happened, said together with what to do next. */
  protected readonly news = signal<string>('');
  private readonly broken = new WeakSet<File>();
  protected readonly doubtful = signal<Doubtful | null>(null);

  protected readonly isJustSaved = signal(false);
  protected readonly isAny = computed(() => this.item()?.kind === 'wanted');
  protected readonly isReady = computed(() => this.item()?.status === 'Ready');
  /** The catalogue has such things by now, and one from there has taken the place of this one. */
  protected readonly isCollected = computed(() => this.isAny() && this.isReady());
  protected readonly taken = computed(() => photosBySide(this.images()));
  protected readonly takenSides = computed(() => SIDES.filter((side) => this.taken().has(side)));
  /** The side to photograph now; null when there are all of them. */
  protected readonly side = computed<Side | null>(
    () => SIDES.find((side) => !this.taken().has(side)) ?? null,
  );
  protected readonly number = computed(() => SIDES.indexOf(this.side() ?? 'place') + 1);
  protected readonly isEnough = computed(() => this.taken().size >= MIN_PERSONAL_PHOTOS);
  protected readonly isKnown = computed(() => {
    const key = this.item()?.classes[0]?.key;
    return key !== undefined && !!this.known()?.has(key);
  });
  /** The configuration that waits for this thing. */
  protected readonly waiting = computed(() => this.draft.at(this.for()));
  protected readonly isIn = computed(() => this.configurations().filter((c) => this.isPartOf(c)));
  /** Honestly what the device can do with it now. */
  protected readonly readiness = computed(() => {
    if (this.isKnown()) {
      return 'items.readyKnown';
    }
    return this.isIn().length > 0 ? 'items.readyLearning' : 'items.readyUnknown';
  });
  protected readonly without = new Paged(
    computed(() => this.configurations().filter((c) => !this.isPartOf(c))),
  );

  private watching = false;
  private isGone = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.isGone = true));
  }

  async ngOnInit(): Promise<void> {
    try {
      const [item, images, consent] = await Promise.all([
        this.api.getDataset(this.id()),
        this.api.listImages(this.id()),
        this.api.photoConsent(),
      ]);
      this.consent.set(consent);
      this.images.set(images);
      this.item.set(item);
      if (!this.isReady()) {
        // What was wrong with a photo was perhaps said on a page that is closed by now.
        this.news.set(this.problemsOf(images).join(' '));
        void this.watch();
      }
    } catch (e) {
      this.error.set(catalogErrorKey(e));
      return;
    }
    // The photos are useful without the devices service, so its failure is not shown.
    const [models, configurations] = await Promise.all([
      this.devices.models().catch(() => null),
      this.devices.configurations().catch(() => []),
    ]);
    this.known.set(models && new Set(models.flatMap((m) => m.labels)));
    this.configurations.set(configurations);
  }

  protected agreed(at: string | null): void {
    this.consent.set(at);
    // The pressed button is gone: continue from the one that took its place.
    this.focus('.pick');
  }

  /** The button stays focusable while photos are sent, so it still gets clicks. */
  protected pick(input: HTMLInputElement): void {
    if (!this.busy()) {
      input.click();
    }
  }

  protected async picked(input: HTMLInputElement): Promise<void> {
    const photos = [...(input.files ?? [])];
    input.value = '';
    if (photos.length > 0) {
      // Another photo instead of the doubtful one; those chosen after it still wait.
      await this.take([...photos, ...(this.doubtful()?.rest ?? [])]);
    }
  }

  protected async keepDoubtful(): Promise<void> {
    const { photo, rest } = this.doubtful()!;
    await this.take([photo, ...rest], photo);
    this.focus('.pick, .finish');
  }

  /** Looks at every photo and sends those before the first doubtful one. */
  private async take(photos: readonly File[], accepted?: File): Promise<void> {
    if (this.busy()) {
      return;
    }
    let flaw: PhotoFlaw | null = null;
    let fine = 0;
    this.busy.set(true);
    try {
      for (; fine < photos.length; fine++) {
        const photo = photos[fine];
        if (photo !== accepted && !this.refusalOf(photo)) {
          const seen = await this.photoCheck.check(photo);
          if (seen === 'Unreadable') {
            this.broken.add(photo);
          } else if (seen) {
            flaw = seen;
            break;
          }
        }
      }
    } finally {
      this.busy.set(false);
    }
    if (fine > 0) {
      await this.send(photos.slice(0, fine));
    } else {
      this.news.set('');
    }
    // Nothing to ask about when every side is taken already.
    if (flaw && this.side() && !this.error()) {
      this.doubtful.set({ photo: photos[fine], flaw, rest: photos.slice(fine + 1) });
      this.focus('.pick');
    }
  }

  /** Enough photos: the thing is ready as soon as the site has looked at all of them. */
  protected async finish(): Promise<void> {
    await this.run(() => this.complete());
  }

  protected async retake(side: Side): Promise<void> {
    const isSure = await this.confirm.ask({
      title: 'items.confirmRemove',
      text: 'items.confirmRemoveText',
      action: 'items.remove',
      danger: 'removes',
      params: { side: this.nameOf(side) },
    });
    if (!isSure) {
      return;
    }
    await this.run(async () => {
      await this.api.deleteImage(this.id(), this.taken().get(side)!.id);
      this.images.set(await this.api.listImages(this.id()));
      this.news.set(this.t('items.photoRemoved', side));
    });
  }

  /** Devices forget the thing until it is ready again. */
  protected async change(): Promise<void> {
    await this.run(async () => {
      this.item.set(await this.api.reopenPersonal(this.id()));
      this.news.set('');
      this.focus('h2');
    });
  }

  protected async addTo(configuration: Configuration): Promise<void> {
    try {
      // Opening this one would put it in the place of another one, with all that is not saved.
      if (this.draft.now()?.id !== configuration.id && !(await this.unsaved.settle())) {
        return;
      }
    } catch (e) {
      this.error.set(devicesErrorKey(e));
      return;
    }
    this.draft.open(configuration);
    this.draft.add(this.thing());
    this.flash.show('items.addedTo', { name: this.item()!.name });
    await this.router.navigate(['/configurations', configuration.id]);
  }

  protected async delete(): Promise<void> {
    await this.run(async () => {
      const { name } = this.item()!;
      await this.api.deleteDataset(this.id());
      // The catalogue keeps its own.
      if (!this.isCollected()) this.draft.remove(this.thing());
      this.flash.show('items.deleted', { name });
      await this.router.navigateByUrl('/items');
    });
  }

  private thing(): Thing {
    const { id, name, classes } = this.item()!;
    const { key } = classes[0];
    if (this.isCollected()) {
      return { id: null, name, key, state: 'catalogue' };
    }
    return { id, name, key, state: this.isAny() ? 'any' : this.isReady() ? 'ready' : 'unfinished' };
  }

  private isPartOf({ things, items }: Configuration): boolean {
    return this.isCollected()
      ? things.includes(this.item()!.classes[0].key)
      : items.some((i) => i.itemId === this.id());
  }

  /** One at a time, each for the next side that is missing. More than that are left out. */
  private async send(photos: readonly File[]): Promise<void> {
    this.doubtful.set(null);
    await this.run(async () => {
      const added: Side[] = [];
      const problems: string[] = [];
      for (const photo of photos) {
        const side = this.side();
        if (!side) {
          problems.push(this.i18n.translate('items.tooMany', { count: SIDES.length }));
          break;
        }
        const refusal = this.refusalOf(photo);
        if (refusal) {
          problems.push(this.i18n.translate(refusal));
          continue;
        }
        if (photos.length > 1) {
          this.news.set(this.t('items.sending', side));
        }
        try {
          const sent = await this.api.uploadImage(this.id(), namedAfter(side, photo));
          this.images.update((all) => [...all, sent]);
          added.push(side);
        } catch (e) {
          // Those that got there are named, so that they are not sent again.
          this.news.set(this.whatWasAdded(added));
          this.error.set(catalogErrorKey(e));
          return;
        }
      }
      this.news.set([this.whatWasAdded(added), ...problems].join(' ').trim());
      if (!this.side()) {
        await this.complete();
      }
    });
    void this.watch();
  }

  private whatWasAdded(sides: readonly Side[]): string {
    return sides.length > 0
      ? this.i18n.translate('items.photoAdded', { sides: sides.map(this.nameOf).join(', ') })
      : '';
  }

  private async complete(): Promise<void> {
    this.news.set(this.i18n.translate('items.checking'));
    const bad = await this.checked();
    if (bad === null) {
      this.news.set(this.i18n.translate('items.checkingLong'));
      return;
    }
    if (bad.length > 0) {
      this.news.set(bad.join(' '));
      this.focus('.pick');
      return;
    }
    this.item.set(await this.api.markPersonalReady(this.id()));
    this.isJustSaved.set(true);
    this.news.set('');
    this.focus('h2');
  }

  /**
   * Waits until every photo has been cleaned; what is wrong with those that do not count, side by
   * side. `null` when it takes too long. It goes on when the person leaves the page, so that the
   * thing gets ready all the same.
   */
  private async checked(): Promise<string[] | null> {
    const id = this.id();
    const before = this.images().filter((i) => i.status === 'Uploaded');
    const until = Date.now() + this.waitMs;
    let now = await this.api.listImages(id);
    while (now.some((i) => i.status === 'Uploaded')) {
      if (Date.now() > until) {
        this.images.set(now);
        return null;
      }
      await new Promise((r) => setTimeout(r, this.pollMs));
      now = await this.api.listImages(id);
    }
    this.images.set(now);
    return this.problemsOf(now.filter((i) => before.some((b) => b.id === i.id)));
  }

  /** Says what is wrong with a photo as soon as the site knows, and not after all the others. */
  private async watch(): Promise<void> {
    if (this.watching) return;
    this.watching = true;
    try {
      const until = Date.now() + this.waitMs;
      const waiting = () => this.images().filter((i) => i.status === 'Uploaded');
      while (waiting().length > 0 && Date.now() < until && !this.isGone) {
        await new Promise((r) => setTimeout(r, this.pollMs));
        // Sending and saving look at the photos themselves.
        if (this.busy() || this.isGone) continue;
        const before = waiting().map((i) => i.id);
        const now = await this.api.listImages(this.id());
        if (this.busy()) continue;
        this.images.set(now);
        const bad = this.problemsOf(now.filter((i) => before.includes(i.id)));
        if (bad.length > 0) this.news.set(bad.join(' '));
      }
    } catch {
      // The next photo or saving asks again.
    } finally {
      this.watching = false;
    }
  }

  /** Side by side: what is wrong with the last photo of a side that has no good one yet. */
  private problemsOf(images: readonly ImageItem[]): string[] {
    const now = this.images();
    const problems = new Map<Side, string>();
    for (const i of images) {
      const side = sideOf(i);
      if (!side || this.taken().has(side) || (i.status !== 'Rejected' && !i.duplicateOf)) {
        continue;
      }
      const first = now.find((other) => other.id === i.duplicateOf);
      const same = first && sideOf(first);
      problems.set(
        side,
        i.status === 'Rejected'
          ? `${this.t('items.rejected', side)} ${this.i18n.translate(`dataset.rejection.${i.rejection ?? 'Unreadable'}`)}`
          : this.i18n.translate('items.same', {
              side: this.nameOf(side),
              other: same ? this.nameOf(same) : '',
            }),
      );
    }
    return [...problems.values()];
  }

  private readonly nameOf = (side: Side): string => this.i18n.translate(`items.side.${side}.name`);

  private t(key: string, side: Side): string {
    return this.i18n.translate(key, { side: this.nameOf(side) });
  }

  private refusalOf(photo: File): string | null {
    if (this.broken.has(photo)) {
      return 'items.refusal.Unreadable';
    }
    if (!IMAGE_TYPES.includes(photo.type)) {
      return 'items.refusal.UnsupportedImageType';
    }
    if (photo.size === 0) {
      return 'items.refusal.EmptyFile';
    }
    return photo.size > MAX_IMAGE_BYTES ? 'items.refusal.FileTooLarge' : null;
  }

  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
    } catch (e) {
      this.news.set('');
      this.error.set(catalogErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }
}
