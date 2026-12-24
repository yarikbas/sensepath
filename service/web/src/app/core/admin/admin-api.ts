import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { Role } from '../auth/auth.models';
import {
  ADMIN_STATS_API,
  ADMIN_USERS_API,
  AdminStats,
  USERS_PAGE_SIZE,
  UserPage,
} from './admin.models';
import { Period } from './report';

/** Admin calls: combined statistics (gateway) and users with their roles (identity). */
@Injectable({ providedIn: 'root' })
export class AdminApi {
  private readonly http = inject(HttpClient);

  stats({ from, to }: Period): Promise<AdminStats> {
    return firstValueFrom(this.http.get<AdminStats>(ADMIN_STATS_API, { params: { from, to } }));
  }

  users(search: string, page: number): Promise<UserPage> {
    let params = new HttpParams();
    if (search.trim()) {
      params = params.set('search', search.trim());
    }
    params = params.set('page', page).set('pageSize', USERS_PAGE_SIZE);
    return firstValueFrom(this.http.get<UserPage>(ADMIN_USERS_API, { params }));
  }

  async setRoles(id: string, roles: Role[]): Promise<void> {
    await firstValueFrom(this.http.put(`${ADMIN_USERS_API}/${id}/roles`, { roles }));
  }

  async setBlocked(id: string, blocked: boolean): Promise<void> {
    const url = `${ADMIN_USERS_API}/${id}/block`;
    await firstValueFrom(blocked ? this.http.put(url, null) : this.http.delete(url));
  }
}
