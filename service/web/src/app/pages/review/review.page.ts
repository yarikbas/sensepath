import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';
import { AnnotatedImage, Box, Dataset } from '../../core/catalog/catalog.models';
import { Dictate } from '../../core/dictation/dictate';

/**
 * Admin: one dataset's labels drawn on its photos, then approve or send back with a note
 * (`/review/:id`). Each photo's text alternative lists what is marked, so the review is not
 * only visual.
 */
@Component({
  selector: 'app-review-page',
  imports: [
    Dictate,
    RouterLink,
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
  ],
  templateUrl: './review.page.html',
  styleUrl: './review.page.scss',
})
export class ReviewPage implements OnInit {
  private readonly api = inject(CatalogApi);
  private readonly router = inject(Router);
  private readonly i18n = inject(TranslocoService);

  readonly id = input.required<string>();

  protected readonly dataset = signal<Dataset | null>(null);
  protected readonly images = signal<AnnotatedImage[]>([]);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly boxCount = computed(() =>
    this.images().reduce((sum, i) => sum + i.boxes.length, 0),
  );
  protected note = '';

  async ngOnInit(): Promise<void> {
    try {
      const [dataset, images] = await Promise.all([
        this.api.getDataset(this.id()),
        this.api.annotations(this.id()),
      ]);
      this.dataset.set(dataset);
      this.images.set(images);
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    }
  }

  protected className(box: Box): string {
    return this.dataset()?.classes.find((c) => c.id === box.classId)?.name ?? box.classId;
  }

  protected alt(image: AnnotatedImage): string {
    const labels = image.boxes.length
      ? image.boxes.map((b) => this.className(b)).join(', ')
      : this.i18n.translate('review.nothingMarked');
    return this.i18n.translate('review.photoAlt', { name: image.fileName ?? image.id, labels });
  }

  protected approve(): Promise<void> {
    return this.decide(() => this.api.approve(this.id()));
  }

  protected reject(): Promise<void> {
    if (!this.note.trim()) {
      this.error.set('review.noteRequired');
      return Promise.resolve();
    }
    return this.decide(() => this.api.reject(this.id(), this.note.trim()));
  }

  private async decide(action: () => Promise<Dataset>): Promise<void> {
    this.error.set(null);
    this.busy.set(true);
    try {
      await action();
      await this.router.navigate(['/review']);
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }
}
