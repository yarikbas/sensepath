import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AdminApi } from '../../core/admin/admin-api';
import { AdminAction, AdminStats, isMoney, seriesSummary } from '../../core/admin/admin.models';
import { periodOf, todayUtc } from '../../core/admin/report';
import { formatMoney } from '../../core/billing/billing.models';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { isNetworkError } from '../form-utils';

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

/** Where an admin starts (`/admin`): what waits for them, four numbers and what admins did lately. */
@Component({
  selector: 'app-admin-page',
  imports: [RouterLink, MatButtonModule, TranslocoPipe, LocalDatePipe],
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
  protected readonly journalError = signal<string | null>(null);
  protected readonly shown = signal(JOURNAL_STEP);

  protected readonly loaded = computed(() => this.stats() !== null);

  protected readonly waiting = computed(() =>
    WAITING.flatMap((w) => {
      const count = this.stats()?.services[w.service]?.counters[w.counter] ?? 0;
      return count > 0 ? [{ ...w, count }] : [];
    }),
  );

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
  protected readonly hasMore = computed(() => (this.actions()?.length ?? 0) > this.shown());

  async ngOnInit(): Promise<void> {
    await Promise.all([this.loadStats(), this.loadJournal()]);
  }

  protected more(): void {
    this.shown.update((n) => n + 2 * JOURNAL_STEP);
  }

  private async loadStats(): Promise<void> {
    try {
      this.stats.set(await this.api.stats(periodOf('days30', todayUtc())));
    } catch (e) {
      this.error.set(isNetworkError(e) ? 'common.networkError' : 'admin.loadFailed');
    }
  }

  private async loadJournal(): Promise<void> {
    try {
      const [actions, admins] = await Promise.all([
        this.api.journal(),
        // Without the names the journal still says what was done.
        this.api.users({ role: 'admin' }).catch(() => null),
      ]);
      this.admins.set(
        Object.fromEntries((admins?.items ?? []).map((a) => [a.id, a.displayName || a.email])),
      );
      this.actions.set(actions);
    } catch (e) {
      this.journalError.set(isNetworkError(e) ? 'common.networkError' : 'admin.journal.failed');
    }
  }

  private tell({ kind, subject, details }: AdminAction): string {
    const key = `admin.journal.${kind}`;
    if (kind === 'rolesChanged') {
      return this.i18n.translate(key, { subject, roles: this.roles(details ?? '') });
    }
    if (kind === 'pricesChanged') {
      const [oldMonth, oldTrial, month, trial] = (details ?? '').split(' ').map(Number);
      const money = (cents: number) => formatMoney(cents, subject, this.i18n.getActiveLang());
      return this.i18n.translate(key, {
        oldMonth: money(oldMonth),
        month: money(month),
        oldTrial,
        trial,
      });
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
