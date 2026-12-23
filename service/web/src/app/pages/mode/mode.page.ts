import { Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { SELF_CHOSEN, SITE_MODES } from '../../core/auth/access';
import { Role } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { serviceErrorKey } from '../form-utils';

/** Which part of the site to work with (`/settings/mode`). Staff modes are offered only to people who have the role. */
@Component({
  selector: 'app-mode-page',
  imports: [MatButtonModule, TranslocoPipe],
  template: `
    <h1>{{ 'pages.mode' | transloco }}</h1>
    <p>{{ 'mode.intro' | transloco }}</p>
    <p role="status" tabindex="-1">
      @if (switched(); as mode) {
        {{ 'mode.switched' | transloco: { mode: 'roles.' + mode | transloco } }}
      }
    </p>
    @if (error(); as e) {
      <p role="alert" class="error">{{ e | transloco }}</p>
    }
    @for (mode of modes(); track mode) {
      <section [attr.aria-labelledby]="'mode-' + mode">
        <h2 [id]="'mode-' + mode">{{ 'roles.' + mode | transloco }}</h2>
        <p>{{ 'mode.' + mode | transloco }}</p>
        @if (mode === auth.mode()) {
          <p class="current">{{ 'mode.current' | transloco }}</p>
        } @else {
          <button
            mat-stroked-button
            type="button"
            [attr.data-mode]="mode"
            [attr.aria-label]="
              'mode.switchNamed' | transloco: { mode: 'roles.' + mode | transloco }
            "
            [disabled]="busy()"
            disabledInteractive
            (click)="switchTo(mode)"
          >
            {{ 'mode.switch' | transloco }}
          </button>
        }
      </section>
    }
  `,
  styles: `
    .current {
      font-weight: 600;
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class ModePage {
  protected readonly auth = inject(AuthService);
  private readonly focus = injectFocusAfterRender();

  protected readonly modes = computed(() =>
    SITE_MODES.filter(
      (m) => (SELF_CHOSEN as readonly Role[]).includes(m) || this.auth.roles().includes(m),
    ),
  );
  protected readonly busy = signal(false);
  protected readonly switched = signal<Role | null>(null);
  protected readonly error = signal<string | null>(null);

  protected async switchTo(mode: Role): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.switched.set(null);
    this.error.set(null);
    try {
      await this.auth.switchMode(mode);
      this.switched.set(mode);
      // The pressed button is gone.
      this.focus('[role="status"]');
    } catch (e) {
      this.error.set(serviceErrorKey(e) ?? 'mode.failed');
    } finally {
      this.busy.set(false);
    }
  }
}
