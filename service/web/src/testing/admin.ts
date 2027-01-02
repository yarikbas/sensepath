import { AdminStats, DayValue, UserPage } from '../app/core/admin/admin.models';

/** 30 days ending 2026-12-10 with `values` placed at the end (oldest first). */
export function days(values: number[]): DayValue[] {
  const result: DayValue[] = [];
  const end = Date.UTC(2026, 11, 10);
  for (let i = 29; i >= 0; i--) {
    const day = new Date(end - i * 86_400_000).toISOString().slice(0, 10);
    const index = values.length - 1 - i;
    result.push({ day, value: index >= 0 ? values[index] : 0 });
  }
  return result;
}

export const STATS: AdminStats = {
  services: {
    identity: {
      counters: { users: 12, confirmed: 10, admins: 1, support: 1 },
      daily: { registrations: days([1, 0, 3]) },
    },
    catalog: null,
    billing: {
      counters: { accounts: 12, paying: 3, revenueCents: 1500 },
      daily: { revenueCents: days([500, 0, 1000]) },
    },
  },
  unavailable: ['catalog'],
};

export const USERS: UserPage = {
  items: [
    {
      id: 'u1',
      email: 'olena@example.com',
      displayName: 'Олена',
      preferredLanguage: 'uk',
      roles: ['user'],
      blocked: false,
      registeredAt: '2026-11-02T09:00:00Z',
      annotatorRequest: null,
    },
    {
      id: 'u2',
      email: 'admin@example.com',
      displayName: 'Адмін',
      preferredLanguage: 'uk',
      roles: ['user', 'admin'],
      blocked: false,
      registeredAt: '2026-11-02T09:00:00Z',
      annotatorRequest: null,
    },
  ],
  total: 2,
  page: 1,
  pageSize: 20,
};
