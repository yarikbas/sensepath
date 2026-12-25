import { Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ACCESS, Area, canOpen, modesWith } from '../../core/auth/access';
import { AuthService } from '../../core/auth/auth.service';
import { Advice, NextStep, Step } from '../../core/next-step/next-step';
import { Narrator } from '../../core/narrator/narrator';
import { News } from '../../core/news/news.service';
import { LinkPipe } from '../../core/site-map/link.pipe';
import { Choices } from '../choices/choices';

/** Nothing to press; and a returned dataset is already among the news. */
const SILENT: readonly Step[] = [
  'guest',
  'done',
  'unknown',
  'returned',
  'helped',
  'quiet',
  // The work of these two has its place in the menu; an admin is told how much of it waits.
  'annotate',
  'answer',
];

@Component({
  selector: 'app-home-page',
  imports: [Choices, LinkPipe, RouterLink, MatButtonModule, TranslocoPipe],
  template: `
    <h1>
      @if (auth.user(); as user) {
        {{ 'home.user' | transloco: { name: user.displayName } }}
      } @else {
        {{ 'home.title' | transloco }}
      }
    </h1>
    @if (closed(); as c) {
      <p role="alert" class="closed">{{ c.key | transloco: { modes: c.modes } }}</p>
      @if (c.modes) {
        <p>
          <a class="mode" routerLink="/settings/mode">{{ 'pages.mode' | transloco }}</a>
        </p>
      }
    }
    @if (auth.user()) {
      @if (step(); as s) {
        <section class="next-step" aria-labelledby="step-title">
          <h2 id="step-title">{{ 'nextStep.title' | transloco }}</h2>
          <a mat-flat-button [routerLink]="s.path | link">{{
            'nextStep.' + s.step | transloco: s
          }}</a>
        </section>
      } @else if (step() === null && auth.mode() === 'user') {
        <!-- With nothing left to do the other keys still stay where they were. -->
        <a mat-flat-button class="usual" routerLink="/device/model/items">{{
          'pages.items' | transloco
        }}</a>
      }
      <app-choices page="home" />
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
      <p class="intro">{{ 'home.guest' | transloco }}</p>
      <app-choices page="home" leading />
    }
    @if (!narrator.on()) {
      <p class="intro">{{ 'home.voiceHint' | transloco }}</p>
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
  protected readonly narrator = inject(Narrator);
  protected readonly news = inject(News);
  private readonly nextStep = inject(NextStep);
  /** Null when there is nothing left to do, undefined until it is known. */
  protected readonly step = signal<Advice | null | undefined>(undefined);

  constructor() {
    effect(() => {
      this.step.set(undefined);
      if (this.auth.user()) {
        void this.nextStep
          .find()
          .then((next) => this.step.set(SILENT.includes(next.step) ? null : next));
      }
    });
  }
}
