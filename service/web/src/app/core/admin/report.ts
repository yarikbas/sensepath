import { DayValue, seriesSummary } from './admin.models';

/** Days of the services' clocks (UTC), `YYYY-MM-DD`. Both belong to the period. */
export interface Period {
  from: string;
  to: string;
}

export const PERIOD_CHOICES = ['week', 'days30', 'thisMonth', 'lastMonth', 'year', 'own'] as const;
export type PeriodChoice = Exclude<(typeof PERIOD_CHOICES)[number], 'own'>;

/** The same limit as in the services (`AdminStatsExtensions.MostDays`). */
export const MOST_DAYS = 366;

const DAY = 86_400_000;
const isoDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export const todayUtc = (now = new Date()): string => isoDay(now.getTime());

export function periodOf(choice: PeriodChoice, today: string): Period {
  const end = Date.parse(today);
  const lastDays = (days: number): Period => ({ from: isoDay(end - (days - 1) * DAY), to: today });
  const firstOfMonth = `${today.slice(0, 7)}-01`;
  switch (choice) {
    case 'week':
      return lastDays(7);
    case 'days30':
      return lastDays(30);
    case 'year':
      return lastDays(365);
    case 'thisMonth':
      return { from: firstOfMonth, to: today };
    case 'lastMonth': {
      const to = isoDay(Date.parse(firstOfMonth) - DAY);
      return { from: `${to.slice(0, 7)}-01`, to };
    }
  }
}

export function isPeriod({ from, to }: Period, today: string): boolean {
  const days = (Date.parse(to) - Date.parse(from)) / DAY + 1;
  return days >= 1 && days <= MOST_DAYS && to <= today;
}

export interface ReportColumn {
  name: string;
  /** The values are cents. */
  money: boolean;
  points: DayValue[];
}

/**
 * A row for each day and one with the sums. Excel guesses UTF-8 only from the mark at the beginning, and splits the
 * cells and reads the numbers by the rules of the language: a Ukrainian one needs semicolons and decimal commas.
 */
export function reportCsv(
  columns: ReportColumn[],
  words: { day: string; total: string },
  lang: string,
): string {
  const [separator, decimal] = lang === 'uk' ? [';', ','] : [',', '.'];
  const text = (value: string): string =>
    /[",;\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  const number = (column: ReportColumn, value: number): string =>
    column.money ? (value / 100).toFixed(2).replace('.', decimal) : String(value);

  const days = columns[0]?.points.map((p) => p.day) ?? [];
  const rows = [
    [words.day, ...columns.map((c) => c.name)].map(text),
    ...days.map((day, i) => [day, ...columns.map((c) => number(c, c.points[i]?.value ?? 0))]),
    [text(words.total), ...columns.map((c) => number(c, seriesSummary(c.points).total))],
  ];
  return '\uFEFF' + rows.map((row) => row.join(separator) + '\r\n').join('');
}
