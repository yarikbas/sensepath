import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { News } from '../../core/news/news.service';

@Component({
  selector: 'app-home-page',
  imports: [RouterLink, MatButtonModule, TranslocoPipe],
  template: `
    <h1>{{ 'home.title' | transloco }}</h1>
    @if (closed()) {
      <p role="alert" class="closed">{{ 'home.closed' | transloco }}</p>
      <p>
        <a class="mode" routerLink="/settings/mode">{{ 'pages.mode' | transloco }}</a>
      </p>
    }
    @if (auth.user(); as user) {
      <p>{{ 'home.user' | transloco: { name: user.displayName } }}</p>
      @if (news.answers().length + news.returned().length > 0) {
        <section class="news" aria-labelledby="news-title">
          <h2 id="news-title">{{ 'home.newsTitle' | transloco }}</h2>
          <ul>
            @for (t of news.answers(); track t.id) {
              <li>
                <a [routerLink]="['/support', t.id]">{{
                  'home.answers' | transloco: { subject: t.subject }
                }}</a>
              </li>
            }
            @for (d of news.returned(); track d.id) {
              <li>
                <a [routerLink]="['/datasets', d.id]">{{
                  'home.returned' | transloco: { name: d.name }
                }}</a>
              </li>
            }
          </ul>
        </section>
      }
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
  /** The person asked for a page that the current mode does not open. */
  protected readonly closed = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(map((params) => params.has('closed'))),
  );
  protected readonly auth = inject(AuthService);
  protected readonly news = inject(News);
}
