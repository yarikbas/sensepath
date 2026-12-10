import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';
import { DatasetSummary } from '../../core/catalog/catalog.models';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';

/** Admin: datasets whose labels wait for review, oldest first (`/review`). */
@Component({
  selector: 'app-review-list-page',
  imports: [RouterLink, TranslocoPipe, LocalDatePipe],
  templateUrl: './review-list.page.html',
})
export class ReviewListPage implements OnInit {
  private readonly api = inject(CatalogApi);

  protected readonly queue = signal<DatasetSummary[] | null>(null);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.queue.set(await this.api.reviewQueue());
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    }
  }
}
