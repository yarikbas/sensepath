import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, OnInit, inject, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@jsverse/transloco';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';
import { Starter, StarterPhoto } from '../../core/catalog/catalog.models';
import { MAX_NAME } from '../dataset-form/dataset-form.page';
import { focusFirstInvalid } from '../form-utils';
import { Dictate } from '../../core/dictation/dictate';

/** The ready-made dataset: look at it and take a copy, whole or only some classes (`/datasets/starter`). */
@Component({
  selector: 'app-starter-page',
  imports: [
    Dictate,
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
  ],
  templateUrl: './starter.page.html',
  styleUrl: './starter.page.scss',
})
export class StarterPage implements OnInit {
  private readonly api = inject(CatalogApi);
  private readonly router = inject(Router);
  private readonly formRef = viewChild<ElementRef<HTMLFormElement>>('formEl');

  protected readonly maxName = MAX_NAME;
  protected readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(MAX_NAME)]],
  });

  protected readonly starter = signal<Starter | null>(null);
  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  protected readonly credits = signal<StarterPhoto[] | null>(null);
  protected readonly busy = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      const starter = await this.api.starter();
      this.form.patchValue({ name: starter.name });
      this.selected.set(new Set(starter.classes.map((c) => c.id)));
      this.starter.set(starter);
    } catch (e) {
      const none = e instanceof HttpErrorResponse && e.status === 404;
      this.loadError.set(none ? 'starter.none' : catalogErrorKey(e));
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

  protected async copy(starter: Starter): Promise<void> {
    this.error.set(null);
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      focusFirstInvalid(this.formRef()!.nativeElement);
      return;
    }
    const classIds = starter.classes.map((c) => c.id).filter((id) => this.selected().has(id));
    if (classIds.length === 0) {
      this.error.set('catalogErrors.NoClasses');
      return;
    }
    this.busy.set(true);
    try {
      const name = this.form.getRawValue().name.trim();
      const created = await this.api.copyStarter({ name, classIds });
      await this.router.navigate(['/datasets', created.id]);
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }

  protected async showCredits(): Promise<void> {
    this.error.set(null);
    this.busy.set(true);
    try {
      this.credits.set(await this.api.starterPhotos());
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }

  protected shows(photo: StarterPhoto): string {
    const names = new Map(this.starter()?.classes.map((c) => [c.id, c.name]));
    return photo.classIds.map((id) => names.get(id) ?? '').join(', ');
  }
}
