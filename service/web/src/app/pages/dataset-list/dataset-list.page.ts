import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorIntl, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSortModule, Sort, SortDirection } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { TranslocoPipe } from '@jsverse/transloco';
import { keepsOnlyItems } from '../../core/auth/access';
import { AuthService } from '../../core/auth/auth.service';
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
import { Dictate } from '../../core/dictation/dictate';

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
 * "My datasets" ("My things" for people who only use a device): a table with search, status filter, sorting and paging.
 * The filters live in the address bar, so a reload, a bookmark or the Back button keep them.
 */
@Component({
  selector: 'app-datasets-page',
  imports: [
    Dictate,
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatPaginatorModule,
    MatSortModule,
    MatTableModule,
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

  protected readonly itemsOnly = keepsOnlyItems(inject(AuthService));
  protected readonly words = this.itemsOnly ? 'items' : 'datasets';
  protected readonly statuses: readonly DatasetStatus[] = this.itemsOnly
    ? ['Draft', 'Ready']
    : DATASET_STATUSES;
  protected readonly columns = this.itemsOnly
    ? ['name', 'status', 'updatedAt']
    : ['name', 'status', 'classCount', 'updatedAt'];
  protected readonly pageSizes = [10, 20, 50];

  protected readonly query = signal<
    Required<Pick<DatasetQuery, 'sort' | 'page' | 'pageSize'>> & DatasetQuery
  >(this.readQuery());
  protected readonly items = signal<DatasetSummary[]>([]);
  protected readonly total = signal(0);
  protected readonly loaded = signal(false);
  protected readonly failed = signal(false);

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

  protected sortBy(sort: Sort): void {
    const field = sort.active as 'name' | 'updatedAt';
    const order: DatasetSort =
      sort.direction === '' ? DEFAULT_SORT : sort.direction === 'asc' ? field : `-${field}`;
    this.apply({ sort: order, page: 1 });
  }

  protected changePage(event: PageEvent): void {
    this.apply({ page: event.pageIndex + 1, pageSize: event.pageSize });
  }

  protected sortField(): string {
    return this.query().sort.replace('-', '');
  }

  protected sortDirection(): SortDirection {
    return this.query().sort.startsWith('-') ? 'desc' : 'asc';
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
        kind: this.itemsOnly ? 'personal' : 'training',
      });
      this.items.set(page.items);
      this.total.set(page.total);
      this.failed.set(false);
    } catch {
      this.items.set([]);
      this.total.set(0);
      this.failed.set(true);
    } finally {
      this.loaded.set(true);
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
