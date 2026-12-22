import { Component, OnInit, computed, inject, signal } from '@angular/core';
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
import { formatMoney } from '../../core/billing/billing.models';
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

/** Admin dashboard: numbers and 30-day charts from every service (`/admin`). */
@Component({
  selector: 'app-admin-page',
  imports: [RouterLink, TranslocoPipe],
  templateUrl: './admin.page.html',
  styleUrl: './admin.page.scss',
})
export class AdminPage implements OnInit {
  private readonly api = inject(AdminApi);
  private readonly i18n = inject(TranslocoService);

  protected readonly width = CHART_WIDTH;
  protected readonly height = CHART_HEIGHT;
  protected readonly stats = signal<AdminStats | null>(null);
  protected readonly error = signal<string | null>(null);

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

  async ngOnInit(): Promise<void> {
    try {
      this.stats.set(await this.api.stats());
    } catch (e) {
      this.error.set(isNetworkError(e) ? 'common.networkError' : 'admin.loadFailed');
    }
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
        x: Math.round(i * step),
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

  private day(day: string): string {
    return new Intl.DateTimeFormat(this.i18n.getActiveLang(), {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(new Date(`${day}T00:00:00Z`));
  }
}
