import { Component, OnInit, computed, inject, input, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { catalogErrorKey, lostPhoto } from '../../core/catalog/catalog-errors';
import {
  Box,
  CheckDecision,
  CheckPhoto,
  DatasetClass,
  MAX_REFUSAL_NOTE,
  PHOTO_REFUSALS,
  PhotoRefusal,
} from '../../core/catalog/catalog.models';
import { injectClassKey } from '../../core/catalog/class-key';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { BoxEditor } from './box-editor';

/**
 * Annotators: one photo at a time, picked at random (`/labeling/photo`). They outline the things, correct
 * the name of a thing where it is wrong and send, or refuse the photo and say why. With an `id` it is an
 * own decision that they correct (`/labeling/history/:id`).
 */
@Component({
  selector: 'app-check-page',
  imports: [RouterLink, MatButtonModule, TranslocoPipe, BoxEditor],
  templateUrl: './check.page.html',
  styleUrl: './check.page.scss',
})
export class CheckPage implements OnInit {
  private readonly api = inject(CatalogApi);
  private readonly router = inject(Router);
  private readonly classKey = injectClassKey();
  private readonly focus = injectFocusAfterRender();
  private readonly editor = viewChild(BoxEditor);

  /** A photo from the history; without it the next one from the queue. */
  readonly id = input<string>();

  protected readonly refusals = PHOTO_REFUSALS;
  protected readonly maxNote = MAX_REFUSAL_NOTE;

  protected readonly photo = signal<CheckPhoto | null>(null);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly waiting = signal<number | null>(null);
  /** Own photos, which somebody else has to check. */
  protected readonly ownWaiting = signal(0);
  protected readonly boxes = signal<Box[]>([]);
  /** The thing that the next box will be. */
  protected readonly classId = signal('');
  /** The names as they are in the fields. */
  protected readonly names = signal<Record<string, string>>({});
  /** Choosing why the photo is not good, instead of outlining. */
  protected readonly refusing = signal(false);
  protected readonly refusal = signal<PhotoRefusal | null>(null);
  protected readonly note = signal('');
  protected readonly status = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);

  /** What the owner took the photo for comes first, things that only the annotator sees there come last. */
  protected readonly classes = computed(() => {
    const photo = this.photo();
    const asked = [...(photo?.classes ?? [])].sort(
      (a, b) => Number(b.id === photo?.classId) - Number(a.id === photo?.classId),
    );
    const known = new Set(asked.map((c) => c.id));
    return [...asked, ...this.others().filter((c) => !known.has(c.id))];
  });
  protected readonly main = computed(() => this.classes()[0]);
  /** Things of the catalogue that are on the photo too. */
  private readonly others = signal<DatasetClass[]>([]);
  private readonly catalogue = signal<DatasetClass[]>([]);
  /** What can still be added to the list. */
  protected readonly more = computed(() => {
    const listed = new Set(this.classes().map((c) => c.id));
    return this.catalogue()
      .filter((c) => !listed.has(c.id))
      .sort((a, b) => a.name.localeCompare(b.name));
  });
  /** One of the things that the photo is for has a box. */
  protected readonly outlined = computed(() => {
    const asked = new Set(this.photo()?.classes.map((c) => c.id));
    return this.boxes().some((b) => asked.has(b.classId));
  });
  protected readonly canRefuse = computed(
    () => this.refusal() !== null && (this.refusal() !== 'Other' || this.note().trim() !== ''),
  );

  async ngOnInit(): Promise<void> {
    void this.api.checkCatalogue().then(
      (all) => this.catalogue.set(all ?? []),
      () => undefined, // the photo can be checked without it
    );
    await this.open();
  }

  private open(): Promise<void> {
    const id = this.id();
    return id ? this.load(() => this.api.checkedPhoto(id)) : this.next();
  }

  protected count(classId: string): number {
    return this.boxes().filter((b) => b.classId === classId).length;
  }

  protected colour(classId: string): number {
    return this.classes().findIndex((c) => c.id === classId) % 6;
  }

  /** Another thing is on the photo too: the next box will be of it. */
  protected addThing(list: HTMLSelectElement): void {
    const thing = this.more().find((c) => c.id === list.value);
    list.value = '';
    if (thing) {
      this.others.update((all) => [...all, thing]);
      this.classId.set(thing.id);
    }
  }

  protected rename(classId: string, name: string): void {
    this.names.update((all) => ({ ...all, [classId]: name }));
  }

  protected addBox(): void {
    this.editor()?.add();
  }

  protected skip(): Promise<void> {
    this.status.set(null);
    return this.next(this.photo()?.id);
  }

  protected startRefusing(): void {
    this.error.set(null);
    this.refusing.set(true);
    this.focus('.refusals input');
  }

  protected backToBoxes(): void {
    this.error.set(null);
    this.refusing.set(false);
    this.focus('.refuse');
  }

  protected async send(): Promise<void> {
    if (!this.outlined()) {
      this.error.set('catalogErrors.NoBoxes');
      return;
    }
    await this.decide(async (photo) => {
      for (const thing of photo.classes) {
        await this.correct(photo.id, thing);
      }
      return { boxes: this.boxes() };
    });
  }

  protected async refuse(): Promise<void> {
    const refusal = this.refusal();
    if (!refusal || !this.canRefuse()) {
      this.error.set(refusal ? 'check.needNote' : 'check.needReason');
      return;
    }
    const note = refusal === 'Other' ? this.note().trim() : null;
    await this.decide(() => Promise.resolve({ refusal, note }));
  }

  protected photoFailed(): void {
    this.error.set('check.photoFailed');
  }

  private async decide(decision: (photo: CheckPhoto) => Promise<CheckDecision>): Promise<void> {
    const photo = this.photo();
    if (!photo || this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.status.set(null);
    try {
      await this.api.decide(photo.id, await decision(photo));
      if (this.id()) {
        await this.router.navigate(['/labeling/history']);
        return;
      }
      await this.nextAfter('check.sent', 'check.saved');
    } catch (e) {
      const lost = lostPhoto(e);
      if (lost && !this.id()) {
        await this.nextAfter(`check.${lost}`, `check.${lost}Only`);
      } else {
        this.error.set(catalogErrorKey(e));
      }
    } finally {
      this.busy.set(false);
    }
  }

  /** This photo is done with: it must not stay with its buttons when the next one does not come. */
  private async nextAfter(done: string, doneAlone: string): Promise<void> {
    this.status.set(done);
    await this.next();
    if (this.error()) {
      this.photo.set(null);
      this.focus('button.retry');
    }
    if (!this.photo()) {
      this.status.set(doneAlone);
    }
  }

  protected retry(): Promise<void> {
    this.status.set(null);
    return this.open();
  }

  /** The class may turn out to be one of the catalogue: then the boxes are of that one. */
  private async correct(photoId: string, thing: DatasetClass): Promise<void> {
    const name = this.names()[thing.id]?.trim() ?? '';
    if (thing.library || name === thing.name || this.count(thing.id) === 0) {
      return;
    }
    const used = await this.api.correctClass(photoId, thing.id, {
      key: this.classKey(name) || thing.key,
      name,
    });
    this.photo.update((p) =>
      p ? { ...p, classes: p.classes.map((c) => (c.id === thing.id ? used : c)) } : p,
    );
    this.names.update((all) => ({ ...all, [used.id]: used.name }));
    this.boxes.update((all) =>
      all.map((b) => (b.classId === thing.id ? { ...b, classId: used.id } : b)),
    );
    if (this.classId() === thing.id) {
      this.classId.set(used.id);
    }
  }

  private async next(insteadOf?: string): Promise<void> {
    await this.load(() => this.api.nextPhoto(insteadOf));
    try {
      const summary = await this.api.checkSummary();
      this.waiting.set(summary.waiting);
      this.ownWaiting.set(summary.ownWaiting);
    } catch {
      this.waiting.set(null); // only a number next to the heading
    }
  }

  private async load(call: () => Promise<CheckPhoto | null>): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.show(await call());
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    } finally {
      this.loading.set(false);
    }
  }

  private show(photo: CheckPhoto | null): void {
    this.photo.set(photo);
    this.boxes.set(photo?.boxes ?? []);
    this.others.set(photo?.others ?? []);
    this.names.set(Object.fromEntries((photo?.classes ?? []).map((c) => [c.id, c.name])));
    this.classId.set(this.main()?.id ?? '');
    this.refusal.set(photo?.refusal ?? null);
    this.note.set(photo?.refusalNote ?? '');
    this.refusing.set(photo?.check === 'Refused');
    this.focus('h1');
  }
}
