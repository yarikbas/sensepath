import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { IDENTITY_API, Role } from '../auth/auth.models';
import { BILLING_API } from '../billing/billing.models';
import { TRAINING_API } from '../training/training.models';
import {
  ADMIN_STATS_API,
  ADMIN_USERS_API,
  AdminAction,
  AdminStats,
  Journal,
  USERS_PAGE_SIZE,
  UserPage,
  UserQuery,
} from './admin.models';
import { Period } from './report';

/** So many actions a service tells at once (`AdminJournalExtensions.PageSize`): fewer mean there are no older ones. */
export const JOURNAL_PAGE = 100;

/** Admin calls: combined statistics (gateway) and users with their roles (identity). */
@Injectable({ providedIn: 'root' })
export class AdminApi {
  private readonly http = inject(HttpClient);

  stats({ from, to }: Period): Promise<AdminStats> {
    return firstValueFrom(this.http.get<AdminStats>(ADMIN_STATS_API, { params: { from, to } }));
  }

  users({ search, role, annotatorRequests, page = 1 }: UserQuery): Promise<UserPage> {
    let params = new HttpParams().set('page', page).set('pageSize', USERS_PAGE_SIZE);
    if (search?.trim()) {
      params = params.set('search', search.trim());
    }
    if (role) {
      params = params.set('role', role);
    }
    if (annotatorRequests) {
      params = params.set('annotatorRequests', true);
    }
    return firstValueFrom(this.http.get<UserPage>(ADMIN_USERS_API, { params }));
  }

  /** How these people are called; an account that was deleted is not in the answer. */
  names(ids: readonly string[]): Promise<Record<string, string>> {
    return firstValueFrom(
      this.http.get<Record<string, string>>(`${ADMIN_USERS_API}/names`, { params: { ids } }),
    );
  }

  async setRoles(id: string, roles: Role[]): Promise<void> {
    await firstValueFrom(this.http.put(`${ADMIN_USERS_API}/${id}/roles`, { roles }));
  }

  /** The person asked to become an annotator and hears "no"; saying "yes" is giving the role. */
  async declineAnnotator(id: string): Promise<void> {
    await firstValueFrom(this.http.delete(`${ADMIN_USERS_API}/${id}/annotator-request`));
  }

  /**
   * What admins have done (before a moment), the newest first. Every service keeps its own part; one that does not
   * answer is left out, the others are still shown.
   */
  async journal(before?: string): Promise<Journal> {
    const params: Record<string, string> = before ? { before } : {};
    const parts = await Promise.allSettled(
      [IDENTITY_API, TRAINING_API, BILLING_API].map((service) =>
        firstValueFrom(this.http.get<AdminAction[]>(`${service}/admin/journal`, { params })),
      ),
    );
    const answered = parts.filter((p) => p.status === 'fulfilled');
    if (answered.length === 0) {
      throw (parts[0] as PromiseRejectedResult).reason;
    }
    const time = (at: string) => Date.parse(at);
    // Between two actions of one service there may be older ones of another that it has not told yet: a part ends
    // where the first of the full answers ends.
    const next =
      answered
        .filter((p) => p.value.length >= JOURNAL_PAGE)
        .map((p) => p.value.at(-1)!.at)
        .sort((a, b) => time(b) - time(a))[0] ?? null;
    const actions = answered
      .flatMap((p) => p.value)
      .filter((a) => next === null || time(a.at) >= time(next))
      .sort((a, b) => time(b.at) - time(a.at));
    return { actions, next };
  }

  async setBlocked(id: string, blocked: boolean): Promise<void> {
    const url = `${ADMIN_USERS_API}/${id}/block`;
    await firstValueFrom(blocked ? this.http.put(url, null) : this.http.delete(url));
  }
}
