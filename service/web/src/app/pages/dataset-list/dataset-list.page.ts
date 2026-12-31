import { Component, computed, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorIntl, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { TranslocoPipe } from '@jsverse/transloco';
import { CatalogApi } from '../../core/catalog/catalog-api';
import {
  DATASET_STATUSES,
  DatasetQuery,
  DatasetSort,
  DatasetStatus,
  DatasetSummary,
} from '../../core/catalog/catalog.models';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { TranslatedPaginatorIntl } from '../../core/i18n/translated-paginator-intl';

const DEFAULT_SORT: DatasetSort = '-updatedAt';
const SORTS: readonly DatasetSort[] = [
  'name',
  '-name',
  'updatedAt',
  '-updatedAt',
  'createdAt',
  '-createdAt',
];

/**
 * Helpers: "My datasets" as cards, with search, a filter by state and pages.
 * The filters live in the address bar, so a reload, a bookmark or the Back button keep them.
 */
@Component({
  selector: 'app-datasets-page',
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatPaginatorModule,
    TranslocoPipe,
    LocalDatePipe,
  ],
  providers: [{ provide: MatPaginatorIntl, useClass: TranslatedPaginatorIntl }],
  templateUrl: './dataset-list.page.html',
  styleUrl: './dataset-list.page.scss',
})
export class DatasetsPage {
  private readonly api = inject(CatalogApi);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly statuses = DATASET_STATUSES;

  protected readonly query = signal<
    Required<Pick<DatasetQuery, 'sort' | 'page' | 'pageSize'>> & DatasetQuery
  >(this.readQuery());
  protected readonly items = signal<DatasetSummary[]>([]);
  protected readonly total = signal(0);
  protected readonly loaded = signal(false);
  protected readonly failed = signal(false);

  protected readonly filtered = computed(() => !!this.query().search || !!this.query().status);

  protected readonly filters = new FormGroup({
    search: new FormControl(this.query().search ?? '', { nonNullable: true }),
    status: new FormControl<string>(this.query().status ?? '', { nonNullable: true }),
  });

  constructor() {
    void this.load();
  }

  protected search(): void {
    const { search, status } = this.filters.getRawValue();
    this.apply({
      search: search.trim() || undefined,
      status: (status || undefined) as DatasetStatus | undefined,
      page: 1,
    });
  }

  protected changePage(event: PageEvent): void {
    this.apply({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }

  private apply(changes: Partial<DatasetQuery>): void {
    const next = { ...this.query(), ...changes };
    this.query.set(next);
    void this.router.navigate([], {
      queryParams: {
        search: next.search ?? null,
        status: next.status ?? null,
        sort: next.sort === DEFAULT_SORT ? null : next.sort,
        page: next.page === 1 ? null : next.page,
      },
      replaceUrl: true,
    });
    void this.load();
  }

  private async load(): Promise<void> {
    const q = this.query();
    const request: DatasetQuery = {};
    if (q.search) request.search = q.search;
    if (q.status) request.status = q.status;
    request.sort = q.sort;
    request.page = q.page;
    request.pageSize = q.pageSize;
    try {
      const page = await this.api.listDatasets({
        ...request,
        kind: 'training',
      });
      if (this.query() !== q) {
        return; // the answer to the newer question may already be on the page
      }
      const last = Math.ceil(page.total / q.pageSize);
      if (page.items.length === 0 && last > 0 && q.page > last) {
        // The last dataset of the page was removed; the pages before it are still there.
        this.apply({ page: last });
        return;
      }
      this.items.set(page.items);
      this.total.set(page.total);
      this.failed.set(false);
    } catch {
      if (this.query() !== q) {
        return;
      }
      this.items.set([]);
      this.total.set(0);
      this.failed.set(true);
    } finally {
      if (this.query() === q) {
        this.loaded.set(true);
      }
    }
  }

  private readQuery() {
    const params = this.route.snapshot.queryParamMap;
    const status = params.get('status') as DatasetStatus | null;
    const sort = params.get('sort') as DatasetSort | null;
    const page = Number(params.get('page'));
    return {
      search: params.get('search') || undefined,
      status: status && DATASET_STATUSES.includes(status) ? status : undefined,
      sort: sort && SORTS.includes(sort) ? sort : DEFAULT_SORT,
      page: Number.isInteger(page) && page > 0 ? page : 1,
      pageSize: 20,
    };
  }
}
