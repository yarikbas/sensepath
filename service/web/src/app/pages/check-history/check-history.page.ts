import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatPaginatorIntl, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { TranslocoPipe } from '@jsverse/transloco';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { catalogErrorKey } from '../../core/catalog/catalog-errors';
import { CheckHistory } from '../../core/catalog/catalog.models';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { TranslatedPaginatorIntl } from '../../core/i18n/translated-paginator-intl';
import { PageError } from '../../core/ui/page-error';

/** What an annotator has checked, the newest first (`/labeling/history`). */
@Component({
  selector: 'app-check-history-page',
  imports: [
    PageError,
    RouterLink,
    MatButtonModule,
    MatPaginatorModule,
    TranslocoPipe,
    LocalDatePipe,
  ],
  providers: [{ provide: MatPaginatorIntl, useClass: TranslatedPaginatorIntl }],
  templateUrl: './check-history.page.html',
  styleUrl: './check-history.page.scss',
})
export class CheckHistoryPage implements OnInit {
  private readonly api = inject(CatalogApi);

  protected readonly history = signal<CheckHistory | null>(null);
  protected readonly error = signal<string | null>(null);

  ngOnInit(): Promise<void> {
    return this.load(1);
  }

  protected turn(event: PageEvent): Promise<void> {
    return this.load(event.pageIndex + 1);
  }

  private async load(page: number): Promise<void> {
    this.error.set(null);
    try {
      this.history.set(await this.api.checkHistory(page));
    } catch (e) {
      this.error.set(catalogErrorKey(e));
    }
  }
}
