import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { map } from 'rxjs';
import { ACCESS, Area, canOpen, modesWith } from './access';
import { AuthService } from './auth.service';

/** Why the person is on their first page: they asked for one that the current mode does not open. */
@Component({
  selector: 'app-closed-note',
  imports: [RouterLink, TranslocoPipe],
  template: `
    @if (closed(); as c) {
      <p role="alert" class="closed">{{ c.key | transloco: { modes: c.modes } }}</p>
      @if (c.modes) {
        <p>
          <a class="mode" routerLink="/settings/mode">{{ 'pages.mode' | transloco }}</a>
        </p>
      }
    }
  `,
})
export class ClosedNote {
  private readonly asked = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(map((params) => params.get('closed'))),
  );
  private readonly auth = inject(AuthService);
  private readonly i18n = inject(TranslocoService);

  protected readonly closed = computed(() => {
    const area = this.asked();
    if (!area || !Object.hasOwn(ACCESS, area) || canOpen(this.auth, area as Area)) {
      return null;
    }
    const modes = modesWith(this.auth, area as Area).map((m) => this.i18n.translate(`roles.${m}`));
    return modes.length > 0
      ? { key: 'home.closed', modes: modes.join(', ') }
      : { key: 'home.notYours', modes: '' };
  });
}
