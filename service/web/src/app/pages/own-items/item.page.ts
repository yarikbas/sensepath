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
import { DevicesApi } from '../../core/devices/devices-api';
import { Configuration } from '../../core/devices/devices.models';
import { PHOTO_CHECK, PhotoFlaw } from '../../core/photos/photo-check';
import { SIDES, Side, namedAfter, photosBySide, sideOf } from '../../core/photos/sides';
import { More, Paged } from '../../core/screens/more';
import { Overview, Part, Parts } from '../../core/screens/parts';
import { Thing } from '../../core/things/things';
import { Flash } from '../../core/ui/flash';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { Icon } from '../../core/ui/icon';
import { IMAGE_POLL_MS } from '../../core/photos/poll';
import { PhotoConsentPanel } from '../photo-consent/photo-consent';

/** A photo that is better taken again; the person decides. */
interface Doubtful {
  photo: File;
  flaw: PhotoFlaw;
}

/** An own thing: its photos one side after another, and where it goes then (`/items/:id`). */
@Component({
  selector: 'app-item-page',
  imports: [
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
  private readonly photoCheck = inject(PHOTO_CHECK);
  private readonly pollMs = inject(IMAGE_POLL_MS);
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
  protected readonly doubtful = signal<Doubtful | null>(null);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private isGone = false;

  protected readonly isJustSaved = signal(false);
  protected readonly isAny = computed(() => this.item()?.kind === 'wanted');
  protected readonly isReady = computed(() => this.item()?.status === 'Ready');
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
  protected readonly waiting = computed(() => (this.for() ? this.draft.now() : null));
  protected readonly isIn = computed(() =>
    this.configurations().filter((c) => c.items.some((i) => i.itemId === this.id())),
  );
  /** Honestly what the device can do with it now. */
  protected readonly readiness = computed(() => {
    if (this.isKnown()) {
      return 'items.readyKnown';
    }
    return this.isIn().length > 0 ? 'items.readyLearning' : 'items.readyUnknown';
  });
  protected readonly without = new Paged(
    computed(() =>
      this.configurations().filter((c) => !c.items.some((i) => i.itemId === this.id())),
    ),
  );

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.isGone = true;
      clearTimeout(this.timer);
    });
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
    if (photos.length === 1) {
      const flaw = this.refusalOf(photos[0]) ? null : await this.photoCheck.check(photos[0]);
      if (flaw) {
        this.news.set('');
        this.doubtful.set({ photo: photos[0], flaw });
        this.focus('.pick');
        return;
      }
    }
    if (photos.length > 0) {
      await this.send(photos);
    }
  }

  protected async keepDoubtful(): Promise<void> {
    const { photo } = this.doubtful()!;
    await this.send([photo]);
    this.focus('.pick, .finish');
  }

  /** Enough photos: the thing is ready as soon as the site has looked at all of them. */
  protected async finish(): Promise<void> {
    await this.run(() => this.complete());
  }

  protected async retake(side: Side): Promise<void> {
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
    this.draft.open(configuration);
    this.draft.add(this.thing());
    this.flash.show('items.addedTo', { name: this.item()!.name });
    await this.router.navigate(['/configurations', configuration.id]);
  }

  protected async delete(): Promise<void> {
    await this.run(async () => {
      const { name } = this.item()!;
      await this.api.deleteDataset(this.id());
      this.draft.remove(this.thing());
      this.flash.show('items.deleted', { name });
      await this.router.navigateByUrl('/items');
    });
  }

  private thing(): Thing {
    const { id, name, classes } = this.item()!;
    return {
      id,
      name,
      key: classes[0].key,
      state: this.isAny() ? 'any' : this.isReady() ? 'ready' : 'unfinished',
    };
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
        const sent = await this.api.uploadImage(this.id(), namedAfter(side, photo));
        this.images.update((all) => [...all, sent]);
        added.push(side);
      }
      this.news.set(
        [
          added.length > 0
            ? this.i18n.translate('items.photoAdded', { sides: added.map(this.nameOf).join(', ') })
            : '',
          ...problems,
        ].join(' '),
      );
      if (!this.side()) {
        await this.complete();
      }
    });
  }

  private async complete(): Promise<void> {
    this.news.set(this.i18n.translate('items.checking'));
    const bad = await this.checked();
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

  /** Waits until every photo has been cleaned; what is wrong with those that do not count, side by side. */
  private async checked(): Promise<string[]> {
    const before = this.images().filter((i) => i.status === 'Uploaded');
    let now = await this.api.listImages(this.id());
    while (now.some((i) => i.status === 'Uploaded') && !this.isGone) {
      await new Promise((r) => (this.timer = setTimeout(r, this.pollMs)));
      now = await this.api.listImages(this.id());
    }
    this.images.set(now);
    return now
      .filter((i) => before.some((b) => b.id === i.id))
      .flatMap((i) => {
        const side = sideOf(i);
        if (!side || (i.status !== 'Rejected' && !i.duplicateOf)) {
          return [];
        }
        const first = now.find((other) => other.id === i.duplicateOf);
        const same = first && sideOf(first);
        return [
          i.status === 'Rejected'
            ? `${this.t('items.rejected', side)} ${this.i18n.translate(`dataset.rejection.${i.rejection ?? 'Unreadable'}`)}`
            : this.i18n.translate('items.same', {
                side: this.nameOf(side),
                other: same ? this.nameOf(same) : '',
              }),
        ];
      });
  }

  private readonly nameOf = (side: Side): string => this.i18n.translate(`items.side.${side}.name`);

  private t(key: string, side: Side): string {
    return this.i18n.translate(key, { side: this.nameOf(side) });
  }

  private refusalOf(photo: File): string | null {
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
