import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { offeredModes } from '../../core/auth/access';
import { Role } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { serviceErrorKey } from '../form-utils';

/**
 * Who a person is on the site (`/settings/mode`): what each role does and for whom it is. Staff roles are offered only
 * to people who have them.
 */
@Component({
  selector: 'app-mode-page',
  imports: [MatButtonModule, TranslocoPipe],
  templateUrl: './mode.page.html',
  styleUrl: './mode.page.scss',
})
export class ModePage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly focus = injectFocusAfterRender();

  protected readonly modes = computed(() => offeredModes(this.auth));
  protected readonly busy = signal(false);
  protected readonly switched = signal<Role | null>(null);
  protected readonly error = signal<string | null>(null);

  /** Annotators are chosen by an admin, everybody else can ask to become one. */
  protected readonly request = computed(() =>
    this.auth.roles().includes('annotator')
      ? null
      : { state: this.auth.user()?.annotatorRequest ?? null },
  );

  /** An admin may have answered since the person signed in. */
  async ngOnInit(): Promise<void> {
    try {
      await this.auth.checkRoles();
    } catch {
      // The modes known until now can still be chosen.
    }
  }

  protected async ask(wanted: boolean): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.switched.set(null);
    this.error.set(null);
    try {
      await this.auth.requestAnnotator(wanted);
      this.focus('.ask-title');
    } catch (e) {
      this.error.set(serviceErrorKey(e) ?? 'modes.askFailed');
    } finally {
      this.busy.set(false);
    }
  }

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
      this.error.set(serviceErrorKey(e) ?? 'modes.failed');
    } finally {
      this.busy.set(false);
    }
  }
}
