import { Role } from '../auth/auth.models';

/** Mirrors `GET /api/admin/stats` of the gateway (each service's `GET /admin/stats`, combined). */

export const ADMIN_STATS_API = '/api/admin/stats';
export const ADMIN_USERS_API = '/api/identity/admin/users';

export interface DayValue {
  /** UTC day, `YYYY-MM-DD`. */
  day: string;
  value: number;
}

export interface ServiceStats {
  counters: Record<string, number>;
  /** 30 days, oldest first. */
  daily: Record<string, DayValue[]>;
}

export interface AdminStats {
  /** null when the service did not answer. */
  services: Record<string, ServiceStats | null>;
  unavailable: string[];
}

export interface AdminUser {
  id: string;
  email: string;
  displayName: string;
  preferredLanguage: string;
  roles: Role[];
  blocked: boolean;
}

export interface UserPage {
  items: AdminUser[];
  total: number;
  page: number;
  pageSize: number;
}

export const ALL_ROLES: readonly Role[] = ['user', 'helper', 'annotator', 'support', 'admin'];

/** Roles that nothing on the site uses yet. They are not offered, only taken away from people who have them. */
const UNUSED_ROLES: readonly Role[] = ['helper', 'annotator'];

export const rolesOffered = (user: AdminUser): Role[] =>
  ALL_ROLES.filter((r) => !UNUSED_ROLES.includes(r) || user.roles.includes(r));

export const USERS_PAGE_SIZE = 20;

/** Counters and series whose names end in `Cents` are money (US cents). */
export const isMoney = (name: string): boolean => name.endsWith('Cents');

/** The sum over the period and the best day (null when every day is 0), for a text alternative to the chart. */
export function seriesSummary(points: DayValue[]): { total: number; best: DayValue | null } {
  let total = 0;
  let best: DayValue | null = null;
  for (const p of points) {
    total += p.value;
    if (p.value > 0 && (best === null || p.value > best.value)) {
      best = p;
    }
  }
  return { total, best };
}
