import { Component, computed, inject } from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { Choices } from '../choices/choices';

@Component({
  selector: 'app-profile-page',
  imports: [Choices, TranslocoPipe],
  template: `
    <h1>{{ 'profile.title' | transloco }}</h1>
    @if (auth.user(); as user) {
      <dl class="profile intro">
        <dt data-unsaid>{{ 'profile.displayName' | transloco }}</dt>
        <dd data-unsaid>{{ user.displayName }}</dd>
        <dt data-unsaid>{{ 'profile.email' | transloco }}</dt>
        <dd data-unsaid>{{ user.email }}</dd>
        <dt>{{ 'profile.language' | transloco }}</dt>
        <dd>{{ 'settings.languages.' + user.preferredLanguage | transloco }}</dd>
        <dt>{{ 'profile.roles' | transloco }}</dt>
        <dd>{{ roles() }}</dd>
      </dl>
    }
    <app-choices page="profile" />
  `,
  styles: `
    .profile dt {
      font-weight: 600;
      margin-top: 0.75rem;
    }
    .profile dd {
      margin: 0;
    }
  `,
})
export class ProfilePage {
  protected readonly auth = inject(AuthService);
  private readonly i18n = inject(TranslocoService);
  protected readonly roles = computed(() =>
    (this.auth.user()?.roles ?? []).map((r) => this.i18n.translate(`roles.${r}`)).join(', '),
  );
}
