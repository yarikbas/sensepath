import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { AdminApi } from '../../core/admin/admin-api';
import { ALL_ROLES, AdminUser, USERS_PAGE_SIZE, UserPage } from '../../core/admin/admin.models';
import { AuthService } from '../../core/auth/auth.service';
import { Role } from '../../core/auth/auth.models';
import { Confirm } from '../../core/ui/confirm';
import { isNetworkError } from '../form-utils';
import { Dictate } from '../../core/dictation/dictate';

/** Users and their roles: support can look, an admin can change roles and block people (`/admin/users`). */
@Component({
  selector: 'app-admin-users-page',
  imports: [Dictate, MatButtonModule, TranslocoPipe],
  templateUrl: './admin-users.page.html',
  styleUrl: './admin-users.page.scss',
})
export class AdminUsersPage implements OnInit {
  private readonly api = inject(AdminApi);
  private readonly auth = inject(AuthService);
  private readonly confirm = inject(Confirm);

  protected readonly allRoles = ALL_ROLES;
  protected readonly canEdit = this.auth.hasAnyRole(['admin']);
  protected readonly me = this.auth.user()?.id;
  protected readonly search = signal('');
  protected readonly page = signal(1);
  protected readonly result = signal<UserPage | null>(null);
  /** Roles being edited, by user id. */
  protected readonly edits = signal<Record<string, Role[]>>({});
  protected readonly error = signal<string | null>(null);
  protected readonly message = signal<{ key: string; name?: string } | null>(null);
  protected readonly pages = computed(() =>
    Math.max(1, Math.ceil((this.result()?.total ?? 0) / USERS_PAGE_SIZE)),
  );

  private asked = 0;

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  protected setSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
  }

  protected async find(event: Event): Promise<void> {
    event.preventDefault();
    this.page.set(1);
    await this.load();
  }

  protected async go(delta: number): Promise<void> {
    this.page.update((p) => Math.min(Math.max(1, p + delta), this.pages()));
    await this.load();
  }

  protected rolesOf(user: AdminUser): Role[] {
    return this.edits()[user.id] ?? user.roles;
  }

  protected toggle(user: AdminUser, role: Role, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    const current = this.rolesOf(user).filter((r) => r !== role);
    const next = checked ? ALL_ROLES.filter((r) => r === role || current.includes(r)) : current;
    this.edits.update((e) => ({ ...e, [user.id]: next }));
  }

  protected async save(user: AdminUser): Promise<void> {
    this.error.set(null);
    this.message.set(null);
    const roles = this.rolesOf(user);
    try {
      await this.api.setRoles(user.id, roles);
      this.show({ ...user, roles });
      this.message.set({ key: 'admin.rolesSaved' });
      if (user.id === this.me) {
        await this.auth.reloadRoles(); // the own menu changes at once
      }
    } catch (e) {
      this.error.set(isNetworkError(e) ? 'common.networkError' : 'admin.rolesFailed');
    }
  }

  protected async setBlocked(user: AdminUser, blocked: boolean): Promise<void> {
    const sure =
      !blocked ||
      (await this.confirm.ask({
        title: 'admin.confirmBlock',
        text: 'admin.confirmBlockText',
        action: 'admin.block',
        params: { name: user.displayName },
      }));
    if (!sure) {
      return;
    }
    this.error.set(null);
    this.message.set(null);
    try {
      await this.api.setBlocked(user.id, blocked);
      this.show({ ...user, blocked });
      const key = blocked ? 'admin.blockedNow' : 'admin.unblockedNow';
      this.message.set({ key, name: user.displayName });
    } catch (e) {
      this.error.set(isNetworkError(e) ? 'common.networkError' : 'admin.blockFailed');
    }
  }

  private show(changed: AdminUser): void {
    this.result.update((r) =>
      r ? { ...r, items: r.items.map((u) => (u.id === changed.id ? changed : u)) } : r,
    );
  }

  private async load(): Promise<void> {
    const question = ++this.asked;
    this.error.set(null);
    try {
      const result = await this.api.users(this.search(), this.page());
      if (question !== this.asked) {
        return; // the answer to the newer question may already be on the page
      }
      this.result.set(result);
      this.edits.set({});
    } catch (e) {
      if (question !== this.asked) {
        return;
      }
      this.error.set(isNetworkError(e) ? 'common.networkError' : 'admin.loadFailed');
    }
  }
}
