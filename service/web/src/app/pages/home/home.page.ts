import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';

@Component({
  selector: 'app-home-page',
  imports: [RouterLink, MatButtonModule, TranslocoPipe],
  template: `
    <h1>{{ 'home.title' | transloco }}</h1>
    @if (auth.user(); as user) {
      <p>{{ 'home.user' | transloco: { name: user.displayName } }}</p>
    } @else {
      <p>{{ 'home.guest' | transloco }}</p>
      <p class="actions">
        <a mat-flat-button routerLink="/login">{{ 'nav.login' | transloco }}</a>
        <a mat-stroked-button routerLink="/register">{{ 'nav.register' | transloco }}</a>
      </p>
    }
    <p>{{ 'home.voiceHint' | transloco }}</p>
  `,
  styles: `
    .actions {
      display: flex;
      gap: 1rem;
      flex-wrap: wrap;
    }
  `,
})
export class HomePage {
  protected readonly auth = inject(AuthService);
}
