import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { SELF_CHOSEN } from '../../core/auth/access';
import { Role } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { RoleChoice } from '../../core/auth/role-choice';
import { serviceErrorKey } from '../form-utils';

const isOwn = (role: Role) => (SELF_CHOSEN as readonly Role[]).includes(role);

/** Part of the profile page: what the person does on the site, which decides what the site shows them. */
@Component({
  selector: 'app-own-roles',
  imports: [MatButtonModule, TranslocoPipe, RoleChoice],
  template: `
    <section aria-labelledby="own-roles-title">
      <h2 id="own-roles-title">{{ 'roleChoice.profileTitle' | transloco }}</h2>
      <p>{{ 'roleChoice.profileIntro' | transloco }}</p>
      <app-role-choice [chosen]="chosen()" (chosenChange)="change($event)" [missing]="missing()" />
      <button
        mat-flat-button
        type="button"
        class="save-roles"
        [disabled]="busy()"
        disabledInteractive
        (click)="save()"
      >
        {{ 'common.save' | transloco }}
      </button>
      <p role="status">
        @if (saved()) {
          {{ 'roleChoice.saved' | transloco }}
        }
      </p>
      @if (error(); as e) {
        <p role="alert" class="error">{{ e | transloco }}</p>
      }
    </section>
  `,
  styles: `
    button {
      margin-top: 1rem;
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class OwnRoles {
  private readonly auth = inject(AuthService);

  protected readonly chosen = signal<readonly Role[]>(this.auth.roles().filter(isOwn));
  protected readonly busy = signal(false);
  protected readonly saved = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly tried = signal(false);
  /** Staff may do only their staff work; everybody else has to do something. */
  private readonly isStaff = computed(() => this.auth.roles().some((r) => !isOwn(r)));
  protected readonly missing = computed(
    () => this.tried() && this.chosen().length === 0 && !this.isStaff(),
  );

  protected change(roles: readonly Role[]): void {
    this.chosen.set(roles);
    this.saved.set(false);
  }

  protected async save(): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.tried.set(true);
    this.saved.set(false);
    this.error.set(null);
    if (this.missing()) {
      return;
    }
    this.busy.set(true);
    try {
      await this.auth.chooseRoles(this.chosen());
      this.saved.set(true);
    } catch (e) {
      this.error.set(serviceErrorKey(e) ?? 'roleChoice.failed');
    } finally {
      this.busy.set(false);
    }
  }
}
