import { InjectionToken, Injectable, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { canOpen } from '../auth/access';
import { AuthService } from '../auth/auth.service';
import { CatalogApi } from '../catalog/catalog-api';
import { DatasetSummary } from '../catalog/catalog.models';
import { SupportApi } from '../support/support-api';
import { TicketSummary } from '../support/support.models';

/** Opening pages quickly one after another asks the services only once in this time. */
export const NEWS_GAP_MS = new InjectionToken<number>('NEWS_GAP_MS', { factory: () => 30_000 });

const READ_KEY = 'sensepath.readAnswers';
const PAGE = 100;

/**
 * What waits for the person: answers from support they have not opened yet, and datasets an
 * annotator gave back. Shown in the menu and on the home page. Which answers were read is kept in the browser.
 */
@Injectable({ providedIn: 'root' })
export class News {
  private readonly auth = inject(AuthService);
  private readonly support = inject(SupportApi);
  private readonly catalog = inject(CatalogApi);
  private readonly gapMs = inject(NEWS_GAP_MS);

  private readonly userId = computed(() => this.auth.user()?.id ?? null);
  /** Another mode of the site waits for other things. */
  private readonly viewer = computed(() => `${this.userId()} ${this.auth.mode()}`);
  private readonly answered = signal<TicketSummary[]>([]);
  private readonly sentBack = signal<DatasetSummary[]>([]);
  private readonly readAt = signal<Record<string, string>>(loadRead());
  private askedAt = 0;

  readonly answers = computed(() =>
    this.answered().filter((t) => this.readAt()[t.id] !== t.updatedAt),
  );
  readonly returned = this.sentBack.asReadonly();

  constructor() {
    effect(() => {
      this.viewer();
      this.answered.set([]);
      this.sentBack.set([]);
      void this.refresh();
    });
    inject(Router)
      .events.pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        if (Date.now() - this.askedAt >= this.gapMs) {
          void this.refresh();
        }
      });
  }

  /** A service that does not answer changes nothing: the next page asks again. */
  async refresh(): Promise<void> {
    const viewer = this.viewer();
    if (this.userId() === null) {
      return;
    }
    this.askedAt = Date.now();
    const [tickets, datasets] = await Promise.allSettled([
      canOpen(this.auth, 'support') ? this.support.mine() : [],
      // Only training datasets are ever sent back.
      canOpen(this.auth, 'starter')
        ? this.catalog.listDatasets({ status: 'Draft', pageSize: PAGE })
        : { items: [] },
    ]);
    if (this.viewer() !== viewer) {
      return;
    }
    if (tickets.status === 'fulfilled') {
      this.answered.set(tickets.value.filter((t) => t.status === 'answered'));
    }
    if (datasets.status === 'fulfilled') {
      this.sentBack.set(datasets.value.items.filter((d) => d.returned));
    }
  }

  /** The person has opened the ticket as it was at `updatedAt`. */
  read(ticketId: string, updatedAt: string): void {
    this.readAt.update((read) => ({ ...read, [ticketId]: updatedAt }));
    try {
      localStorage.setItem(READ_KEY, JSON.stringify(this.readAt()));
    } catch {
      // Storage may be blocked (private mode); the answer then counts as new after a reload.
    }
  }
}

function loadRead(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(READ_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}
