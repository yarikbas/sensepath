import { Injectable, OnDestroy, inject } from '@angular/core';
import { MatPaginatorIntl } from '@angular/material/paginator';
import { TranslocoService } from '@jsverse/transloco';
import { Subscription } from 'rxjs';

/** Material paginator texts (buttons, "items per page", range) from the language files. */
@Injectable()
export class TranslatedPaginatorIntl extends MatPaginatorIntl implements OnDestroy {
  private readonly i18n = inject(TranslocoService);
  private readonly subscription: Subscription;

  constructor() {
    super();
    this.subscription = this.i18n.langChanges$.subscribe(() => this.translate());
    this.translate();
  }

  override getRangeLabel = (page: number, pageSize: number, length: number): string => {
    if (length === 0) {
      return this.i18n.translate('paginator.empty');
    }
    const from = page * pageSize + 1;
    const to = Math.min(from + pageSize - 1, length);
    return this.i18n.translate('paginator.range', { from, to, total: length });
  };

  ngOnDestroy(): void {
    this.subscription.unsubscribe();
  }

  private translate(): void {
    this.itemsPerPageLabel = this.i18n.translate('paginator.itemsPerPage');
    this.nextPageLabel = this.i18n.translate('paginator.next');
    this.previousPageLabel = this.i18n.translate('paginator.previous');
    this.firstPageLabel = this.i18n.translate('paginator.first');
    this.lastPageLabel = this.i18n.translate('paginator.last');
    this.changes.next();
  }
}
