import { Component, computed, inject, signal } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { offeredModes } from '../../core/auth/access';
import { Role } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { serviceErrorKey } from '../form-utils';

/** Which part of the site to work with (`/settings/mode`). Staff modes are offered only to people who have the role. */
@Component({
  selector: 'app-mode-page',
  imports: [TranslocoPipe],
  template: `
    <h1>{{ 'pages.mode' | transloco }}</h1>
    <p class="intro">{{ 'mode.intro' | transloco }}</p>
    <p role="status" tabindex="-1">
      @if (switched(); as mode) {
        {{ 'mode.switched' | transloco: { mode: 'roles.' + mode | transloco } }}
      }
    </p>
    @if (error(); as e) {
      <p role="alert" class="error">{{ e | transloco }}</p>
    }
    <ul class="choices">
      @for (mode of modes(); track mode) {
        <li [class.current]="mode === auth.mode()">
          @if (mode === auth.mode()) {
            <strong>{{ 'roles.' + mode | transloco }}</strong>
            <p>{{ 'mode.current' | transloco }}. {{ 'mode.' + mode | transloco }}</p>
          } @else {
            <button
              type="button"
              [attr.data-mode]="mode"
              [attr.aria-label]="
                'mode.switchNamed' | transloco: { mode: 'roles.' + mode | transloco }
              "
              [attr.aria-describedby]="'mode-' + mode"
              [attr.aria-disabled]="busy()"
              (click)="switchTo(mode)"
            >
              {{ 'roles.' + mode | transloco }}
            </button>
            <p [id]="'mode-' + mode">{{ 'mode.' + mode | transloco }}</p>
          }
        </li>
      }
    </ul>
  `,
  styles: `
    .current {
      border-style: dashed;
    }
    .error {
      color: var(--mat-sys-error);
    }
  `,
})
export class ModePage {
  protected readonly auth = inject(AuthService);
  private readonly focus = injectFocusAfterRender();

  protected readonly modes = computed(() => offeredModes(this.auth));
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
