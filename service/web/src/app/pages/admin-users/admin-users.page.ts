import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatPaginatorIntl, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { TranslocoPipe } from '@jsverse/transloco';
import { AdminApi } from '../../core/admin/admin-api';
import { ALL_ROLES, AdminUser, USERS_PAGE_SIZE, UserPage } from '../../core/admin/admin.models';
import { AuthService } from '../../core/auth/auth.service';
import { Role } from '../../core/auth/auth.models';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { TranslatedPaginatorIntl } from '../../core/i18n/translated-paginator-intl';
import { Confirm } from '../../core/ui/confirm';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { commonErrorKey } from '../form-utils';
import { PageError } from '../../core/ui/page-error';

/** Everybody, people who wait for an answer, or people with one role. */
type Filter = 'all' | 'requests' | Role;

/**
 * People (`/admin/users`): found by e-mail or name; pressing one opens their card with the roles. Support can
 * look, an admin can also give roles, answer those who ask to become annotators, and block.
 */
@Component({
  selector: 'app-admin-users-page',
  imports: [PageError, MatButtonModule, MatPaginatorModule, TranslocoPipe, LocalDatePipe],
  providers: [{ provide: MatPaginatorIntl, useClass: TranslatedPaginatorIntl }],
  templateUrl: './admin-users.page.html',
  styleUrl: './admin-users.page.scss',
})
export class AdminUsersPage implements OnInit {
  private readonly api = inject(AdminApi);
  private readonly auth = inject(AuthService);
  private readonly confirm = inject(Confirm);
  private readonly focus = injectFocusAfterRender();

  /** From the overview: only those who ask to become annotators. */
  readonly requests = input<string>();

  protected readonly allRoles = ALL_ROLES;
  protected readonly canEdit = this.auth.hasAnyRole(['admin']);
  protected readonly me = this.auth.user()?.id;
  protected readonly pageSize = USERS_PAGE_SIZE;
  protected readonly search = signal('');
  protected readonly filter = signal<Filter>('all');
  protected readonly page = signal(1);
  protected readonly result = signal<UserPage | null>(null);
  protected readonly waiting = signal(0);
  protected readonly openId = signal<string | null>(null);
  protected readonly roles = signal<Role[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly message = signal<{ key: string; name?: string } | null>(null);

  protected readonly open = computed(
    () => this.result()?.items.find((u) => u.id === this.openId()) ?? null,
  );
  protected readonly changed = computed(() => {
    const now = this.open()?.roles ?? [];
    return now.length !== this.roles().length || now.some((r) => !this.roles().includes(r));
  });

  private asked = 0;

  async ngOnInit(): Promise<void> {
    if (this.requests() && this.canEdit) {
      this.filter.set('requests');
    }
    await Promise.all([this.load(), this.countWaiting()]);
  }

  protected async find(event: Event, search: string): Promise<void> {
    event.preventDefault();
    this.search.set(search);
    // Whoever is looked for by e-mail may be in any group.
    this.filter.set('all');
    await this.first();
    const found = this.result()?.items;
    if (search.trim() && found?.length === 1) {
      this.show(found[0]);
    }
  }

  protected async choose(filter: string): Promise<void> {
    this.filter.set(filter as Filter);
    await this.first();
  }

  protected async turn(event: PageEvent): Promise<void> {
    this.page.set(event.pageIndex + 1);
    await this.load();
  }

  protected show(user: AdminUser): void {
    this.openId.set(user.id);
    this.roles.set(user.roles);
    this.error.set(null);
    this.message.set(null);
    this.focus('.card h2');
  }

  protected close(): void {
    const id = this.openId();
    this.openId.set(null);
    this.focus(`[data-user="${id}"]`);
  }

  protected toggle(role: Role): void {
    this.roles.update((now) =>
      now.includes(role)
        ? now.filter((r) => r !== role)
        : ALL_ROLES.filter((r) => r === role || now.includes(r)),
    );
  }

  protected async save(user: AdminUser): Promise<void> {
    if (this.roles().length === 0) {
      this.message.set(null);
      this.error.set('admin.noRole');
      return;
    }
    return this.setRoles(user, this.roles(), 'admin.rolesSaved');
  }

  /** "Yes" to a person who asked to become an annotator. */
  protected allow(user: AdminUser): Promise<void> {
    const roles = ALL_ROLES.filter((r) => r === 'annotator' || user.roles.includes(r));
    return this.setRoles(user, roles, 'admin.annotatorAllowed');
  }

  protected decline(user: AdminUser): Promise<void> {
    return this.act('admin.rolesFailed', async () => {
      await this.api.declineAnnotator(user.id);
      this.replace({ ...user, annotatorRequest: 'Declined' });
      this.message.set({ key: 'admin.annotatorDeclined', name: user.displayName });
      await this.countWaiting();
    });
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
    await this.act('admin.blockFailed', async () => {
      await this.api.setBlocked(user.id, blocked);
      this.replace({ ...user, blocked });
      const key = blocked ? 'admin.blockedNow' : 'admin.unblockedNow';
      this.message.set({ key, name: user.displayName });
    });
  }

  private setRoles(user: AdminUser, roles: Role[], done: string): Promise<void> {
    return this.act('admin.rolesFailed', async () => {
      await this.api.setRoles(user.id, roles);
      const answered = roles.includes('annotator');
      this.replace({ ...user, roles, annotatorRequest: answered ? null : user.annotatorRequest });
      this.message.set({ key: done, name: user.displayName });
      if (user.id === this.me) {
        await this.auth.reloadRoles(); // the own menu changes at once
      }
      if (user.annotatorRequest === 'Waiting') {
        await this.countWaiting();
      }
    });
  }

  private async act(failed: string, call: () => Promise<void>): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.message.set(null);
    try {
      await call();
    } catch (e) {
      const isRefused = e instanceof HttpErrorResponse && e.status === 403;
      this.error.set(commonErrorKey(e) ?? (isRefused ? 'admin.notAdmin' : failed));
    } finally {
      this.busy.set(false);
    }
  }

  private replace(changed: AdminUser): void {
    this.result.update((r) =>
      r ? { ...r, items: r.items.map((u) => (u.id === changed.id ? changed : u)) } : r,
    );
    this.roles.set(changed.roles);
  }

  private async first(): Promise<void> {
    this.page.set(1);
    this.openId.set(null);
    this.message.set(null);
    await this.load();
  }

  private async load(): Promise<void> {
    const question = ++this.asked;
    this.error.set(null);
    const filter = this.filter();
    try {
      const result = await this.api.users({
        search: this.search(),
        role: filter === 'all' || filter === 'requests' ? null : filter,
        annotatorRequests: filter === 'requests',
        page: this.page(),
      });
      if (question === this.asked) {
        this.result.set(result); // the answer to a newer question may already be on the page
      }
    } catch (e) {
      if (question === this.asked) {
        this.error.set(commonErrorKey(e) ?? 'admin.loadFailed');
      }
    }
  }

  private async countWaiting(): Promise<void> {
    if (!this.canEdit) {
      return;
    }
    try {
      this.waiting.set((await this.api.users({ annotatorRequests: true })).total);
    } catch {
      // Only a number on a button.
    }
  }
}
