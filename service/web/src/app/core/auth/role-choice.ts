import { Component, input, model } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { SELF_CHOSEN } from './access';
import { Role } from './auth.models';

/** "What will you do here?": the two roles everybody chooses alone, at registration and later in the profile. */
@Component({
  selector: 'app-role-choice',
  imports: [TranslocoPipe],
  template: `
    <fieldset [attr.aria-describedby]="missing() ? 'role-choice-error' : null">
      <legend>{{ 'roleChoice.title' | transloco }}</legend>
      @for (role of offered; track role) {
        <div class="choice">
          <label>
            <input
              type="checkbox"
              [value]="role"
              [checked]="chosen().includes(role)"
              [attr.aria-describedby]="'role-hint-' + role"
              (change)="toggle(role, $event)"
            />
            {{ 'roleChoice.' + role | transloco }}
          </label>
          <p [id]="'role-hint-' + role">{{ 'roleChoice.' + role + 'Hint' | transloco }}</p>
        </div>
      }
      @if (missing()) {
        <p id="role-choice-error" class="error" role="alert">
          {{ 'roleChoice.required' | transloco }}
        </p>
      }
    </fieldset>
  `,
  styles: `
    fieldset {
      margin: 0;
      border: 1px solid var(--mat-sys-outline);
      border-radius: 4px;
    }
    label {
      display: flex;
      gap: 0.5rem;
      align-items: center;
      min-height: 2.75rem;
      font-weight: 600;
    }
    input {
      width: 1.25rem;
      height: 1.25rem;
      flex: none;
    }
    .choice p {
      margin: 0 0 0.5rem 1.75rem;
    }
    .error {
      color: var(--mat-sys-error);
      font-weight: 600;
    }
  `,
})
export class RoleChoice {
  readonly chosen = model.required<readonly Role[]>();
  /** Nothing is chosen, and something has to be. */
  readonly missing = input(false);

  protected readonly offered = SELF_CHOSEN;

  protected toggle(role: Role, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.chosen.update((all) =>
      SELF_CHOSEN.filter((r) => (r === role ? checked : all.includes(r))),
    );
  }
}
