import {
  Component,
  ElementRef,
  OnInit,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@jsverse/transloco';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';
import { ObjectClass, StarterClass } from '../../core/catalog/catalog.models';
import { injectClassKey } from '../../core/catalog/class-key';
import { DatasetImportPanel } from './dataset-import-panel';
import { focusFirstInvalid } from '../form-utils';
import { PageError } from '../../core/ui/page-error';

export const MAX_SET_NAME = 100;

interface Message {
  key: string;
  params?: Record<string, unknown>;
}

const sameName = (a: string, b: string) =>
  a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/**
 * Helpers: what a model should recognise, things of the catalogue and own ones together (`/datasets/new`,
 * `/datasets/:id/edit`). Photos come on the next page.
 */
@Component({
  selector: 'app-set-form-page',
  imports: [
    PageError,
    DatasetImportPanel,
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
  ],
  templateUrl: './set-form.page.html',
  styleUrl: './set-form.page.scss',
})
export class SetFormPage implements OnInit {
  private readonly api = inject(CatalogApi);
  private readonly router = inject(Router);
  private readonly keyOf = injectClassKey();
  private readonly formRef = viewChild<ElementRef<HTMLFormElement>>('formEl');
  private readonly searchField = viewChild<ElementRef<HTMLInputElement>>('searchField');
  private readonly thingField = viewChild<ElementRef<HTMLInputElement>>('thingField');

  /** Route parameter; empty for a new dataset. */
  readonly id = input<string>();

  protected readonly maxName = MAX_SET_NAME;
  protected readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(MAX_SET_NAME)]],
  });
  /** Kept as it is: older datasets may have one. */
  private description: string | null = null;

  private readonly classes = signal<ObjectClass[]>([]);
  private readonly pictures = signal<ReadonlyMap<string, StarterClass>>(new Map());
  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  protected readonly search = signal('');

  /** Things with photos. While the catalogue is being prepared there are none. */
  protected readonly catalogue = computed(() =>
    this.classes()
      .filter((c) => c.library)
      .map((c) => ({ ...c, photos: 0, previewUrl: null, ...this.pictures().get(c.id) })),
  );
  protected readonly found = computed(() => {
    const words = this.search().trim().toLocaleLowerCase();
    return this.catalogue().filter((c) => c.name.toLocaleLowerCase().includes(words));
  });
  protected readonly own = computed(() => this.classes().filter((c) => !c.library));
  protected readonly chosen = computed(() =>
    this.classes().filter((c) => this.selected().has(c.id)),
  );
  protected readonly chosenNames = computed(() =>
    this.chosen()
      .map((c) => c.name)
      .join(', '),
  );

  protected readonly loaded = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly added = signal<Message | null>(null);
  protected readonly addError = signal<string | null>(null);
  /** "Create" pressed right after "Add" has to count the new thing. */
  private adding: Promise<boolean> = Promise.resolve(true);

  async ngOnInit(): Promise<void> {
    try {
      const id = this.id();
      const [classes, starter, dataset] = await Promise.all([
        this.api.listClasses(),
        // Only pictures and numbers: without them the names are enough.
        this.api.starter().catch(() => null),
        id ? this.api.getDataset(id) : null,
      ]);
      this.classes.set(classes);
      this.pictures.set(new Map(starter?.classes.map((c) => [c.id, c])));
      if (dataset) {
        this.form.setValue({ name: dataset.name });
        this.description = dataset.description;
        this.selected.set(new Set(dataset.classes.map((c) => c.id)));
      }
      this.loaded.set(true);
    } catch (e) {
      this.loadError.set(catalogErrorKey(e));
    }
  }

  protected toggle(id: string): void {
    const next = new Set(this.selected());
    if (!next.delete(id)) {
      next.add(id);
    }
    this.selected.set(next);
    if (next.size) this.clearChoiceError();
  }

  private clearChoiceError(): void {
    if (this.error()?.startsWith('sets.form.chooseThing')) this.error.set(null);
  }

  /** A thing that is in the catalogue already is chosen there: it has photos. */
  protected add(field: HTMLInputElement): Promise<boolean> {
    return (this.adding = this.addThing(field));
  }

  /** False when the thing could not be added; its name is then still in the field. */
  private async addThing(field: HTMLInputElement): Promise<boolean> {
    this.added.set(null);
    this.addError.set(null);
    const name = field.value.trim();
    const key = this.keyOf(name);
    if (!key) {
      this.addError.set('sets.form.nameThing');
      field.focus();
      return false;
    }
    const known = this.classes().find((c) => sameName(c.name, name));
    try {
      const thing = known ?? (await this.api.createClass({ key: this.free(key), name }));
      if (!known) {
        this.classes.update((all) => [...all, thing]);
      }
      this.selected.update((ids) => new Set([...ids, thing.id]));
      this.clearChoiceError();
      this.added.set({
        key: thing.library ? 'sets.form.inCatalogue' : 'sets.form.added',
        params: { name: thing.name },
      });
      field.value = '';
      field.focus();
      return true;
    } catch (e) {
      this.addError.set(catalogErrorKey(e));
      return false;
    }
  }

  /** Different names may be the same in Latin letters. */
  private free(key: string): string {
    const taken = new Set(this.classes().map((c) => c.key));
    let free = key;
    for (let n = 2; taken.has(free); n++) {
      free = `${key.slice(0, 46)}-${n}`;
    }
    return free;
  }

  protected async save(): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.error.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      focusFirstInvalid(this.formRef()!.nativeElement);
      return;
    }
    this.busy.set(true);
    try {
      await this.saveForm();
    } finally {
      this.busy.set(false);
    }
  }

  private async saveForm(): Promise<void> {
    const form = this.formRef()!.nativeElement;
    const focus = form.ownerDocument.activeElement;
    await this.adding;
    // A name that was written but not added is meant to be a part of the dataset too.
    const written = this.thingField()?.nativeElement;
    if (written?.value.trim() && !(await this.add(written))) {
      written.focus();
      return;
    }
    if (!form.isConnected) return;
    if (this.chosen().length === 0) {
      this.error.set(this.id() ? 'sets.form.chooseThingEdit' : 'sets.form.chooseThing');
      // A pending addition may have finished after the person moved on to another control.
      if (form.ownerDocument.activeElement === focus) {
        (this.searchField() ?? this.thingField())?.nativeElement.focus();
      }
      return;
    }
    const body = {
      name: this.form.getRawValue().name.trim(),
      description: this.description,
      classIds: this.chosen().map((c) => c.id),
    };
    const id = this.id();
    try {
      const saved = id
        ? await this.api.updateDataset(id, body)
        : await this.api.createDataset({ ...body, kind: 'training' });
      await this.router.navigate(['/datasets', saved.id]);
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    }
  }
}
