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
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { More, Paged } from '../../core/screens/more';
import { Part, Parts } from '../../core/screens/parts';
import { keepsOnlyItems } from '../../core/auth/access';
import { AuthService } from '../../core/auth/auth.service';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';
import { ObjectClass } from '../../core/catalog/catalog.models';
import { DeviceModel } from '../../core/devices/device-model';
import { focusFirstInvalid } from '../form-utils';
import { DatasetImportPanel } from './dataset-import-panel';
import { Dictate } from '../../core/dictation/dictate';

export const MAX_NAME = 100;
export const MAX_DESCRIPTION = 1000;
const MAX_KEY = 50;

interface ClassGroup {
  legend: string;
  has: (c: ObjectClass) => boolean;
}

/** Create a dataset (`/datasets/new`) or edit a draft (`/datasets/:id/edit`). */
@Component({
  selector: 'app-dataset-form-page',
  imports: [
    Dictate,
    DatasetImportPanel,
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    More,
    Part,
    Parts,
    TranslocoPipe,
  ],
  templateUrl: './dataset-form.page.html',
  styleUrl: './dataset-form.page.scss',
})
export class DatasetFormPage implements OnInit {
  private readonly api = inject(CatalogApi);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);
  private readonly formRef = viewChild.required<ElementRef<HTMLFormElement>>('formEl');
  protected readonly parts = viewChild.required(Parts);
  /** The next press saves the form. */
  protected readonly isLast = computed(() => !this.itemsOnly || this.parts().last());

  /** Route parameter; empty for a new dataset. */
  readonly id = input<string>();

  protected readonly itemsOnly = keepsOnlyItems(inject(AuthService));
  protected readonly words = this.itemsOnly ? 'items' : 'datasetForm';

  protected readonly maxName = MAX_NAME;
  protected readonly maxDescription = MAX_DESCRIPTION;

  protected readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(MAX_NAME)]],
    description: ['', Validators.maxLength(MAX_DESCRIPTION)],
    newClass: inject(FormBuilder).nonNullable.group({ className: '', classKey: '' }),
  });

  protected readonly classes = signal<ObjectClass[]>([]);
  private readonly device = inject(DeviceModel);
  /** Class keys of the model on the device; null when they are not known or do not matter. */
  private readonly labels = signal<readonly string[] | null>(null);
  /** The device finds a personal item only when its model knows the kind, so that comes first. */
  protected readonly groups = computed(() => {
    const labels = this.labels();
    const [first, second]: [ClassGroup, ClassGroup] = labels
      ? [
          { legend: 'items.kindsKnown', has: (c) => labels.includes(c.key) },
          { legend: 'items.kindsUnknown', has: (c) => !labels.includes(c.key) },
        ]
      : [
          { legend: 'datasetForm.library', has: (c) => c.library },
          { legend: 'datasetForm.own', has: (c) => !c.library },
        ];
    return [first, second]
      .map(({ legend, has }) => ({ legend, classes: this.classes().filter(has) }))
      .filter((g) => g.classes.length > 0);
  });
  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  /** Kinds one after another, those the device knows first. */
  protected readonly kinds = new Paged(computed(() => this.groups().flatMap((g) => g.classes)));
  protected readonly shownGroups = computed(() => {
    if (!this.itemsOnly) {
      return this.groups();
    }
    const shown = this.kinds.shown();
    return this.groups()
      .map((g) => ({ ...g, classes: g.classes.filter((c) => shown.includes(c)) }))
      .filter((g) => g.classes.length > 0);
  });

  protected readonly loaded = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly classMessage = signal<{ key: string; name?: string } | null>(null);
  protected readonly classError = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      const id = this.id();
      const [classes, dataset, chosen] = await Promise.all([
        this.api.listClasses(),
        id ? this.api.getDataset(id) : null,
        // The form is useful without it, so a failure is not shown.
        this.itemsOnly ? this.device.load().catch(() => null) : null,
      ]);
      this.labels.set(chosen?.model?.labels ?? null);
      this.classes.set(classes);
      if (dataset) {
        this.form.patchValue({ name: dataset.name, description: dataset.description ?? '' });
        this.selected.set(new Set(dataset.classes.map((c) => c.id)));
      }
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    } finally {
      this.loaded.set(true);
    }
  }

  protected toggle(classId: string, checked: boolean): void {
    const next = new Set(this.selected());
    if (checked) {
      next.add(classId);
    } else {
      next.delete(classId);
    }
    this.selected.set(next);
  }

  protected async addClass(event?: Event): Promise<void> {
    event?.preventDefault(); // Enter in these fields must not submit the whole dataset form
    this.classMessage.set(null);
    this.classError.set(null);
    const { className, classKey } = this.form.controls.newClass.getRawValue();
    const name = className.trim();
    const key = classKey.trim().toLowerCase() || this.keyOf(name);
    if (!name || !key) {
      this.classError.set('datasetForm.required');
      return;
    }
    try {
      const created = await this.api.createClass({ key, name });
      this.classes.update((all) => [...all, created]);
      this.toggle(created.id, true);
      this.form.controls.newClass.reset();
      this.classMessage.set({ key: 'datasetForm.classAdded', name: created.name });
    } catch (e) {
      this.classError.set(catalogErrorKey(e));
    }
  }

  /** "Мій гаманець" → "mii-hamanets": people should not have to invent it. */
  private keyOf(name: string): string {
    const latin = this.i18n.translateObject('latin') as Record<string, string>;
    return [...name.toLocaleLowerCase()]
      .map((c) => latin[c] ?? c)
      .join('')
      .replace(/['’ʼ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, MAX_KEY)
      .replace(/^-+|-+$/g, '');
  }

  protected async submit(): Promise<void> {
    this.error.set(null);
    if (this.itemsOnly && !this.parts().next()) {
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      focusFirstInvalid(this.formRef().nativeElement);
      return;
    }
    const { name, description } = this.form.getRawValue();
    // Keep the order the classes are shown in, so the request does not depend on click order.
    const classIds = this.classes()
      .map((c) => c.id)
      .filter((id) => this.selected().has(id));
    const body = { name: name.trim(), description: description.trim() || null, classIds };
    const id = this.id();

    this.busy.set(true);
    try {
      const saved = id
        ? await this.api.updateDataset(id, body)
        : await this.api.createDataset({ ...body, kind: this.itemsOnly ? 'personal' : 'training' });
      // A new item needs photos next.
      const queryParams = this.itemsOnly && !this.id() ? { part: 'photos' } : {};
      await this.router.navigate(['/datasets', saved.id], { queryParams });
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }
}
