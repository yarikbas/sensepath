import { Component, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { Advice, NextStep, Step } from '../../core/next-step/next-step';
import { News } from '../../core/news/news.service';

/** Nothing to press; and a returned dataset is already among the news. */
const SILENT: readonly Step[] = ['guest', 'done', 'unknown', 'returned'];

@Component({
  selector: 'app-home-page',
  imports: [RouterLink, MatButtonModule, TranslocoPipe],
  template: `
    <h1>{{ 'home.title' | transloco }}</h1>
    @if (auth.user(); as user) {
      <p>{{ 'home.user' | transloco: { name: user.displayName } }}</p>
      @if (step(); as s) {
        <section class="next-step" aria-labelledby="step-title">
          <h2 id="step-title">{{ 'nextStep.title' | transloco }}</h2>
          <a mat-flat-button [routerLink]="s.path">{{ 'nextStep.' + s.step | transloco: s }}</a>
        </section>
      }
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
  protected readonly auth = inject(AuthService);
  protected readonly news = inject(News);
  private readonly nextStep = inject(NextStep);
  protected readonly step = signal<Advice | null>(null);

  constructor() {
    effect(() => {
      this.step.set(null);
      if (this.auth.user()) {
        void this.nextStep
          .find()
          .then((next) => this.step.set(SILENT.includes(next.step) ? null : next));
      }
    });
  }
}
