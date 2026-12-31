import { AnnotatorRequest, Role } from '../auth/auth.models';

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
  /** Every day of the period, oldest first. */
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
  registeredAt: string;
  annotatorRequest: AnnotatorRequest | null;
}

export interface UserQuery {
  /** A part of the e-mail or the name. */
  search?: string;
  role?: Role | null;
  /** Only people who asked to become an annotator and wait for the answer. */
  annotatorRequests?: boolean;
  page?: number;
}

export type AdminActionKind =
  | 'rolesChanged'
  | 'blocked'
  | 'unblocked'
  | 'annotatorDeclined'
  | 'modelPublished'
  | 'modelTakenDown'
  | 'pricesChanged';

export interface AdminAction {
  at: string;
  adminId: string;
  kind: AdminActionKind;
  /** The e-mail of a person, the name of a model or the currency, as it was then. */
  subject: string;
  /** Roles as "+annotator -user", the reason, or "oldMonthlyCents oldTrial newMonthlyCents newTrial". */
  details: string | null;
}

/** A part of the journal; older actions are asked for with `before`. */
export interface Journal {
  actions: AdminAction[];
  /** There is something older than this. */
  next: string | null;
}

export interface UserPage {
  items: AdminUser[];
  total: number;
  page: number;
  pageSize: number;
}

export const ALL_ROLES: readonly Role[] = ['user', 'helper', 'annotator', 'support', 'admin'];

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
