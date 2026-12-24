import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AdminApi } from '../../core/admin/admin-api';
import {
  AdminStats,
  DayValue,
  ServiceStats,
  isMoney,
  seriesSummary,
} from '../../core/admin/admin.models';
import {
  MOST_DAYS,
  PERIOD_CHOICES,
  Period,
  ReportColumn,
  isPeriod,
  periodOf,
  reportCsv,
  todayUtc,
} from '../../core/admin/report';
import { formatMoney } from '../../core/billing/billing.models';
import { SAVE_FILE } from '../../core/ui/save-file';
import { isNetworkError } from '../form-utils';

/** Services in the order the dashboard shows them. */
export const DASHBOARD_SERVICES = [
  'identity',
  'catalog',
  'training',
  'devices',
  'billing',
  'support',
] as const;

const CHART_WIDTH = 300;
const CHART_HEIGHT = 80;

interface Bar {
  x: number;
  width: number;
  y: number;
  height: number;
  title: string;
}

interface Chart {
  name: string;
  label: string;
  bars: Bar[];
}

interface ServiceView {
  name: string;
  counters: { key: string; label: string; value: string }[];
  charts: Chart[];
}

/** Admin dashboard: numbers of every service and charts for a chosen period, also as a file (`/admin`). */
@Component({
  selector: 'app-admin-page',
  imports: [
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
  ],
  templateUrl: './admin.page.html',
  styleUrl: './admin.page.scss',
})
export class AdminPage implements OnInit {
  private readonly api = inject(AdminApi);
  private readonly i18n = inject(TranslocoService);
  private readonly saveFile = inject(SAVE_FILE);

  protected readonly width = CHART_WIDTH;
  protected readonly height = CHART_HEIGHT;
  protected readonly stats = signal<AdminStats | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  /** The period of the numbers on the page; the form may already say another one. */
  protected readonly shown = signal<Period | null>(null);

  protected readonly choices = PERIOD_CHOICES;
  protected readonly today = todayUtc();
  protected readonly form = inject(FormBuilder).nonNullable.group({
    choice: 'days30' as (typeof PERIOD_CHOICES)[number],
    ...periodOf('days30', this.today),
  });

  protected readonly views = computed<ServiceView[]>(() => {
    const stats = this.stats();
    if (!stats) {
      return [];
    }
    return DASHBOARD_SERVICES.flatMap((name) => {
      const s = stats.services[name];
      return s ? [this.view(name, s)] : [];
    });
  });

  protected readonly unavailable = computed(() =>
    (this.stats()?.unavailable ?? [])
      .map((name) => this.i18n.translate(`admin.services.${name}`))
      .join(', '),
  );

  protected readonly shownText = computed(() => {
    const period = this.shown();
    return (
      period &&
      this.i18n.translate('admin.report.shown', {
        from: this.day(period.from, true),
        to: this.day(period.to, true),
      })
    );
  });

  ngOnInit(): Promise<void> {
    return this.load();
  }

  protected async load(): Promise<void> {
    if (this.busy()) {
      return;
    }
    const { choice, from, to } = this.form.getRawValue();
    const today = todayUtc();
    const period = choice === 'own' ? { from, to } : periodOf(choice, today);
    if (!isPeriod(period, today)) {
      this.error.set(
        this.i18n.translate('admin.report.periodError', {
          max: MOST_DAYS,
          today: this.day(today, true),
        }),
      );
      return;
    }
    this.error.set(null);
    this.busy.set(true);
    try {
      this.stats.set(await this.api.stats(period));
      this.shown.set(period);
    } catch (e) {
      const key = isNetworkError(e) ? 'common.networkError' : 'admin.loadFailed';
      this.error.set(this.i18n.translate(key));
    } finally {
      this.busy.set(false);
    }
  }

  protected download(): void {
    const stats = this.stats();
    const period = this.shown();
    if (!stats || !period) {
      return;
    }
    const columns = DASHBOARD_SERVICES.flatMap((service): ReportColumn[] =>
      Object.entries(stats.services[service]?.daily ?? {}).map(([key, points]) => {
        const money = isMoney(key);
        const name = this.i18n.translate(`admin.series.${service}.${key}`);
        return { name: money ? `${name}, USD` : name, money, points };
      }),
    );
    const words = {
      day: this.i18n.translate('admin.report.day'),
      total: this.i18n.translate('admin.report.total'),
    };
    const csv = reportCsv(columns, words, this.i18n.getActiveLang());
    this.saveFile(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `sensepath-${period.from}-${period.to}.csv`,
    );
  }

  private view(name: string, stats: ServiceStats): ServiceView {
    return {
      name,
      counters: Object.entries(stats.counters).map(([key, value]) => ({
        key,
        label: this.i18n.translate(`admin.counters.${name}.${key}`),
        value: this.format(key, value),
      })),
      charts: Object.entries(stats.daily).map(([key, points]) => this.chart(name, key, points)),
    };
  }

  private chart(service: string, key: string, points: DayValue[]): Chart {
    const name = this.i18n.translate(`admin.series.${service}.${key}`);
    const max = Math.max(1, ...points.map((p) => p.value));
    const step = CHART_WIDTH / Math.max(points.length, 1);
    const bars = points.map((p, i) => {
      const height = Math.round((p.value / max) * (CHART_HEIGHT - 2));
      return {
        x: i * step,
        width: step * 0.8,
        y: CHART_HEIGHT - height,
        height,
        title: `${this.day(p.day)}: ${this.format(key, p.value)}`,
      };
    });
    const { total, best } = seriesSummary(points);
    const label = best
      ? this.i18n.translate('admin.chartLabel', {
          name,
          total: this.format(key, total),
          day: this.day(best.day),
          best: this.format(key, best.value),
        })
      : this.i18n.translate('admin.chartEmpty', { name });
    return { name, label, bars };
  }

  private format(key: string, value: number): string {
    const lang = this.i18n.getActiveLang();
    return isMoney(key) ? formatMoney(value, 'USD', lang) : value.toLocaleString(lang);
  }

  private day(day: string, withYear = false): string {
    return new Intl.DateTimeFormat(this.i18n.getActiveLang(), {
      day: 'numeric',
      month: withYear ? 'long' : 'short',
      year: withYear ? 'numeric' : undefined,
      timeZone: 'UTC',
    }).format(new Date(`${day}T00:00:00Z`));
  }
}
