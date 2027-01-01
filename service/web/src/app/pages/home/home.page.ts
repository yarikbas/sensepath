import {
  Component,
  DestroyRef,
  InjectionToken,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ACCESS, Area, canOpen, modesWith } from '../../core/auth/access';
import { AuthService } from '../../core/auth/auth.service';
import { Advice, NextStep, Step } from '../../core/next-step/next-step';
import { News } from '../../core/news/news.service';
import { LinkPipe } from '../../core/site-map/link.pipe';
import { FlashPlace } from '../../core/ui/flash';
import { Icon } from '../../core/ui/icon';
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

/** So long the page waits for the news and the next step, in order to be read once and as a whole. */
export const HOME_WAIT_MS = new InjectionToken<number>('HOME_WAIT_MS', { factory: () => 1000 });

@Component({
  selector: 'app-home-page',
  imports: [Choices, FlashPlace, Icon, LinkPipe, RouterLink, MatButtonModule, TranslocoPipe],
  template: `
    @if (auth.user(); as user) {
      <h1>
        {{ 'home.hello' | transloco }}<span data-unsaid>, {{ user.displayName }}</span>
      </h1>
    } @else {
      <h1>{{ 'home.account' | transloco }}</h1>
    }
    <app-flash />
    @if (closed(); as c) {
      <p role="alert" class="closed">{{ c.key | transloco: { modes: c.modes } }}</p>
      @if (c.modes) {
        <p>
          <a class="mode" routerLink="/settings/mode">{{ 'pages.mode' | transloco }}</a>
        </p>
      }
    }
    @if (auth.user()) {
      <app-choices page="home" />
      @if (loading()) {
        <span hidden data-loading></span>
      }
      @if (waiting(); as list) {
        <section class="news" aria-labelledby="news-title">
          <h2 id="news-title">{{ 'home.newsTitle' | transloco }}</h2>
          <ul class="choices">
            @for (n of list; track n.id) {
              <li>
                <app-icon name="news" />
                <a [routerLink]="n.path">{{ n.key | transloco: n.params }}</a>
              </li>
            }
          </ul>
        </section>
      }
      <!-- It is known later than the rest, so it stands last: nothing that is read or numbered moves. -->
      @if (step(); as s) {
        @if (s.step !== 'configuration') {
          <section class="next-step" data-guide aria-labelledby="step-title">
            <h2 id="step-title">{{ 'nextStep.title' | transloco }}</h2>
            <a mat-flat-button [routerLink]="s.path | link">{{
              'nextStep.' + s.step | transloco: s
            }}</a>
          </section>
        }
      } @else if (step() === null && auth.mode() === 'user') {
        <a mat-flat-button class="usual" data-guide routerLink="/items/new">
          <app-icon name="add" />{{ 'pages.itemNew' | transloco }}
        </a>
      }
    } @else {
      <a mat-flat-button routerLink="/login">{{ 'home.accountYes' | transloco }}</a>
      <a mat-stroked-button routerLink="/register">{{ 'home.accountNo' | transloco }}</a>
    }
  `,
  styles: `
    [data-guide] {
      margin-top: 1.5rem !important;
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
  private readonly news = inject(News);
  /** Without the one that is told above the page. */
  protected readonly waiting = computed(() => {
    const rest = this.news.all().filter((n) => n.id !== this.news.shown()?.id);
    return rest.length > 0 ? rest : null;
  });
  private readonly nextStep = inject(NextStep);
  /** Null when there is nothing left to do, undefined until it is known. */
  protected readonly step = signal<Advice | null | undefined>(undefined);

  private readonly isLate = signal(false);
  protected readonly loading = computed(
    () => !this.isLate() && !(this.news.known() && this.step() !== undefined),
  );

  constructor() {
    const limit = setTimeout(() => this.isLate.set(true), inject(HOME_WAIT_MS));
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(limit);
      this.news.listed.set(null);
    });
    effect(() => {
      if (!this.loading()) {
        // What comes after this is told by the line above the page.
        this.news.listed.set(untracked(this.news.all).map((n) => n.id));
      }
    });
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
