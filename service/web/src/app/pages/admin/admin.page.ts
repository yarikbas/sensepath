import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AdminApi } from '../../core/admin/admin-api';
import {
  AdminAction,
  AdminStats,
  Journal,
  isMoney,
  seriesSummary,
} from '../../core/admin/admin.models';
import { periodOf, todayUtc } from '../../core/admin/report';
import { formatMoney } from '../../core/billing/billing.models';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { commonErrorKey } from '../form-utils';
import { PageError } from '../../core/ui/page-error';

/** How many actions are shown before "show more". */
const JOURNAL_STEP = 8;

/** The four numbers: what there is now, and what the last 30 days brought. */
const NUMBERS = [
  { key: 'people', service: 'identity', counter: 'users', series: 'registrations' },
  { key: 'photos', service: 'catalog', counter: 'images', series: 'uploads' },
  { key: 'models', service: 'training', counter: 'publishedModels', series: null },
  { key: 'paying', service: 'billing', counter: 'paying', series: 'revenueCents' },
] as const;

/** What waits for an answer, and where it is given. */
const WAITING = [
  {
    key: 'annotators',
    service: 'identity',
    counter: 'annotatorRequests',
    path: '/admin/users',
    query: { requests: 'true' },
  },
  {
    key: 'tickets',
    service: 'support',
    counter: 'waitingForAdmin',
    path: '/admin/support',
    query: null,
  },
] as const;

/** Every service counts the events it gave up on; somebody has to look at them. */
const FAILED_EVENTS = {
  key: 'events',
  counter: 'failedEvents',
  path: '/admin/statistics',
  query: null,
} as const;

/** Where an admin starts (`/admin`): what waits for them, four numbers and what admins did lately. */
@Component({
  selector: 'app-admin-page',
  imports: [PageError, RouterLink, MatButtonModule, TranslocoPipe, LocalDatePipe],
  templateUrl: './admin.page.html',
  styleUrl: './admin.page.scss',
})
export class AdminPage implements OnInit {
  private readonly api = inject(AdminApi);
  private readonly i18n = inject(TranslocoService);

  private readonly stats = signal<AdminStats | null>(null);
  protected readonly error = signal<string | null>(null);
  private readonly actions = signal<AdminAction[] | null>(null);
  private readonly admins = signal<Record<string, string>>({});
  /** Older actions than these are still in the services. */
  private readonly next = signal<string | null>(null);
  protected readonly journalError = signal<string | null>(null);
  protected readonly moreError = signal(false);
  protected readonly shown = signal(JOURNAL_STEP);

  protected readonly loaded = computed(() => this.stats() !== null);

  protected readonly waiting = computed(() => {
    const services = this.stats()?.services ?? {};
    const failed = Object.values(services).reduce(
      (sum, service) => sum + (service?.counters[FAILED_EVENTS.counter] ?? 0),
      0,
    );
    return [
      ...WAITING.map((w) => ({ ...w, count: services[w.service]?.counters[w.counter] ?? 0 })),
      { ...FAILED_EVENTS, count: failed },
    ].filter((w) => w.count > 0);
  });

  protected readonly unavailable = computed(() =>
    (this.stats()?.unavailable ?? [])
      .map((name) => this.i18n.translate(`admin.services.${name}`))
      .join(', '),
  );

  protected readonly numbers = computed(() =>
    NUMBERS.flatMap(({ key, service, counter, series }) => {
      const stats = this.stats()?.services[service];
      if (!stats) {
        return [];
      }
      const lately = series ? seriesSummary(stats.daily[series] ?? []).total : null;
      return [
        {
          key,
          value: this.format(counter, stats.counters[counter] ?? 0),
          lately: lately === null ? null : this.format(series!, lately),
        },
      ];
    }),
  );

  protected readonly journal = computed(() =>
    this.actions()
      ?.slice(0, this.shown())
      .map((a) => ({
        at: a.at,
        who: this.admins()[a.adminId] ?? this.i18n.translate('admin.journal.somebody'),
        what: this.tell(a),
        reason: a.kind === 'modelTakenDown' ? a.details : null,
      })),
  );
  protected readonly hasMore = computed(
    () => (this.actions()?.length ?? 0) > this.shown() || this.next() !== null,
  );

  async ngOnInit(): Promise<void> {
    await Promise.all([this.loadStats(), this.loadJournal()]);
  }

  protected async more(): Promise<void> {
    const shown = this.shown() + 2 * JOURNAL_STEP;
    const before = this.next();
    this.moreError.set(false);
    if (before !== null && shown > this.actions()!.length) {
      try {
        const older = await this.api.journal(before);
        if (this.next() !== before) {
          return; // pressed twice
        }
        await this.add(older);
      } catch {
        this.moreError.set(true);
      }
    }
    this.shown.set(shown);
  }

  private async loadStats(): Promise<void> {
    try {
      this.stats.set(await this.api.stats(periodOf('days30', todayUtc())));
    } catch (e) {
      this.error.set(commonErrorKey(e) ?? 'admin.loadFailed');
    }
  }

  private async loadJournal(): Promise<void> {
    try {
      await this.add(await this.api.journal());
    } catch (e) {
      this.journalError.set(commonErrorKey(e) ?? 'admin.journal.failed');
    }
  }

  private async add({ actions, next }: Journal): Promise<void> {
    const admins = [...new Set(actions.map((a) => a.adminId))].filter((id) => !this.admins()[id]);
    if (admins.length > 0) {
      // Without the names the journal still says what was done.
      const names = await this.api.names(admins).catch(() => ({}));
      this.admins.update((known) => ({ ...known, ...names }));
    }
    this.actions.update((known) => [...(known ?? []), ...actions]);
    this.next.set(next);
  }

  private tell({ kind, subject, details }: AdminAction): string {
    const key = `admin.journal.${kind}`;
    if (kind === 'rolesChanged') {
      return this.i18n.translate(key, { subject, roles: this.roles(details ?? '') });
    }
    if (kind === 'pricesChanged') {
      const [oldMonth, oldTrial, month, trial] = (details ?? '').split(' ').map(Number);
      const money = (cents: number) => formatMoney(cents, subject, this.i18n.getActiveLang());
      const changed = [
        ...(oldMonth === month
          ? []
          : [this.i18n.translate(`${key}Month`, { old: money(oldMonth), now: money(month) })]),
        ...(oldTrial === trial
          ? []
          : [this.i18n.translate(`${key}Trial`, { old: oldTrial, now: trial })]),
      ];
      return this.i18n.translate(key, { changes: changed.join(', ') });
    }
    return this.i18n.translate(key, { subject });
  }

  /** "+annotator -user" in words. */
  private roles(changes: string): string {
    return changes
      .split(' ')
      .filter(Boolean)
      .map((change) =>
        this.i18n.translate(change.startsWith('-') ? 'admin.journal.took' : 'admin.journal.gave', {
          role: this.i18n.translate(`roles.${change.slice(1)}`),
        }),
      )
      .join(', ');
  }

  private format(key: string, value: number): string {
    const lang = this.i18n.getActiveLang();
    return isMoney(key) ? formatMoney(value, 'USD', lang) : value.toLocaleString(lang);
  }
}
