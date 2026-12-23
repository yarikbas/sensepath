import { Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ACCESS, Area, canOpen, modesWith } from '../../core/auth/access';
import { AuthService } from '../../core/auth/auth.service';
import { Advice, NextStep, Step } from '../../core/next-step/next-step';
import { News } from '../../core/news/news.service';

/** Nothing to press; and a returned dataset is already among the news. */
const SILENT: readonly Step[] = [
  'guest',
  'done',
  'unknown',
  'returned',
  'helped',
  // The work of staff has its place in the menu.
  'annotate',
  'answer',
  'check',
];

@Component({
  selector: 'app-home-page',
  imports: [RouterLink, MatButtonModule, TranslocoPipe],
  template: `
    <h1>{{ 'home.title' | transloco }}</h1>
    @if (closed(); as c) {
      <p role="alert" class="closed">{{ c.key | transloco: { modes: c.modes } }}</p>
    }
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
      <p>
        {{ 'mode.now' | transloco: { mode: 'roles.' + auth.mode() | transloco } }}.
        <a class="mode" routerLink="/settings/mode">{{ 'home.changeMode' | transloco }}</a>
      </p>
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
  private readonly asked = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(map((params) => params.get('closed'))),
  );
  protected readonly auth = inject(AuthService);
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
