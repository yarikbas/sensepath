import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';

@Component({
  selector: 'app-profile-page',
  imports: [TranslocoPipe, RouterLink],
  template: `
    <h1>{{ 'profile.title' | transloco }}</h1>
    @if (auth.user(); as user) {
      <dl class="profile">
        <dt>{{ 'profile.displayName' | transloco }}</dt>
        <dd>{{ user.displayName }}</dd>
        <dt>{{ 'profile.email' | transloco }}</dt>
        <dd>{{ user.email }}</dd>
        <dt>{{ 'profile.language' | transloco }}</dt>
        <dd>{{ user.preferredLanguage }}</dd>
        <dt>{{ 'profile.roles' | transloco }}</dt>
        <dd>{{ roles() }}</dd>
      </dl>
    }
    <p>
      <a class="mode" routerLink="/settings/mode">{{ 'pages.mode' | transloco }}</a>
    </p>
    <p>
      <a routerLink="/profile/delete">{{ 'pages.deleteAccount' | transloco }}</a>
    </p>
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
