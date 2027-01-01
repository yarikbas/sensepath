import {
  DOCUMENT,
  DestroyRef,
  InjectionToken,
  Injectable,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { canOpen } from '../auth/access';
import { AuthService } from '../auth/auth.service';
import { CatalogApi } from '../catalog/catalog-api';
import { DatasetSummary } from '../catalog/catalog.models';
import { DevicesApi } from '../devices/devices-api';
import { Configuration } from '../devices/devices.models';
import { SupportApi } from '../support/support-api';
import { TicketSummary } from '../support/support.models';

/** What a person hears about once and finds on the home page until they have opened it. */
export interface NewsItem {
  /** The same news keeps the same id. */
  id: string;
  /** The translation key and what it needs. */
  key: string;
  params: Record<string, string>;
  path: string;
}

/** Opening pages quickly one after another asks the services only once in this time. */
export const NEWS_GAP_MS = new InjectionToken<number>('NEWS_GAP_MS', { factory: () => 30_000 });

/** How often it looks while the person stays on one page. */
export const NEWS_POLL_MS = new InjectionToken<number>('NEWS_POLL_MS', { factory: () => 60_000 });

/** In a new browser everything is unread, but what ended long ago is no news. */
const FRESH_MS = 7 * 24 * 60 * 60 * 1000;
const READ_KEY = 'sensepath.readAnswers';
const PAGE = 100;

/**
 * What waits for the person: answers from support, models that have finished learning, and datasets an
 * annotator gave back. {@link NewsBar} tells it on any page, the menu counts it and the home page lists
 * it. What has been opened is kept in the browser.
 */
@Injectable({ providedIn: 'root' })
export class News {
  private readonly auth = inject(AuthService);
  private readonly support = inject(SupportApi);
  private readonly catalog = inject(CatalogApi);
  private readonly devices = inject(DevicesApi);
  private readonly document = inject(DOCUMENT);
  private readonly gapMs = inject(NEWS_GAP_MS);

  private readonly userId = computed(() => this.auth.user()?.id ?? null);
  /** Another mode of the site waits for other things. */
  private readonly viewer = computed(() => `${this.userId()} ${this.auth.mode()}`);
  private readonly answered = signal<TicketSummary[]>([]);
  private readonly sentBack = signal<DatasetSummary[]>([]);
  private readonly finished = signal<readonly Configuration[]>([]);
  private readonly readAt = signal<Record<string, string>>(loadRead());
  private askedAt = 0;

  readonly answers = computed(() =>
    this.answered().filter((t) => this.readAt()[t.id] !== t.updatedAt),
  );
  readonly returned = this.sentBack.asReadonly();
  /** Configurations whose model has learned what it did not know. */
  readonly learned = computed(() =>
    this.finished().filter((c) => this.readAt()[c.id] !== c.training?.finishedAt),
  );
  readonly all = computed<readonly NewsItem[]>(() => [
    ...this.answers().map((t) => ({
      id: `${t.id} ${t.updatedAt}`,
      key: t.status === 'closed' && !t.lastFromStaff ? 'news.closed' : 'news.answered',
      params: { subject: t.subject },
      path: `/support/${t.id}`,
    })),
    ...this.learned().map((c) => ({
      id: `${c.id} ${c.training?.finishedAt}`,
      key: c.training?.demo ? 'news.learnedDemo' : 'news.learned',
      params: { name: c.name },
      path: `/configurations/${c.id}`,
    })),
    ...this.returned().map((d) => ({
      id: `${d.id} ${d.updatedAt}`,
      key: 'news.returned',
      params: { name: d.name },
      path: `/datasets/${d.id}`,
    })),
  ]);

  /** The services have been asked and have answered, or cannot. */
  readonly known = signal(false);
  /** What the open home page lists itself; null until it is ready to be read. */
  readonly listed = signal<readonly string[] | null>(null);
  /** What is told above the page right now. */
  readonly shown = signal<NewsItem | null>(null);

  constructor() {
    effect(() => {
      this.viewer();
      this.answered.set([]);
      this.sentBack.set([]);
      this.finished.set([]);
      this.known.set(false);
      void this.refresh();
    });
    const timer = setInterval(() => {
      if (this.document.visibilityState === 'visible') {
        void this.refresh();
      }
    }, inject(NEWS_POLL_MS));
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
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
    const [tickets, datasets, configurations] = await Promise.allSettled([
      canOpen(this.auth, 'support') ? this.support.mine() : [],
      // Only training datasets are ever sent back.
      canOpen(this.auth, 'datasets')
        ? this.catalog.listDatasets({ status: 'Draft', pageSize: PAGE })
        : { items: [] },
      canOpen(this.auth, 'devices') ? this.devices.configurations() : [],
    ]);
    if (this.viewer() !== viewer) {
      return;
    }
    if (tickets.status === 'fulfilled') {
      this.answered.set(tickets.value.filter(hasNews));
    }
    if (datasets.status === 'fulfilled') {
      this.sentBack.set(datasets.value.items.filter((d) => d.returned));
    }
    if (configurations.status === 'fulfilled') {
      this.finished.set(configurations.value.filter(hasJustLearned));
    }
    this.known.set(true);
  }

  /** The person has opened the ticket or the configuration as it was at this moment. */
  read(id: string, at: string): void {
    this.readAt.update((read) => ({ ...read, [id]: at }));
    try {
      localStorage.setItem(READ_KEY, JSON.stringify(this.readAt()));
    } catch {
      // Storage may be blocked (private mode); the answer then counts as new after a reload.
    }
  }
}

/** Support may close a request together with the answer, or without one. */
function hasNews({ status, updatedAt }: TicketSummary): boolean {
  return (
    status === 'answered' || (status === 'closed' && Date.now() - Date.parse(updatedAt) < FRESH_MS)
  );
}

function hasJustLearned({ training }: Configuration): boolean {
  const { finishedAt = null } = training ?? {};
  return finishedAt !== null && Date.now() - Date.parse(finishedAt) < FRESH_MS;
}

function loadRead(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(READ_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}
