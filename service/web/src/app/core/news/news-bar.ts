import {
  Component,
  DOCUMENT,
  DestroyRef,
  InjectionToken,
  computed,
  effect,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { filter } from 'rxjs';
import { Narrator } from '../narrator/narrator';
import { TOUCH_ONLY } from '../ui/touch';
import { VoiceControlService } from '../voice/voice-control.service';
import { NEWS_KEY } from './news-key';
import { News } from './news.service';

/** The name of a new page goes first. */
export const NEWS_PAUSE_MS = new InjectionToken<number>('NEWS_PAUSE_MS', { factory: () => 1200 });

const TOLD_KEY = 'sensepath.toldNews';
/** Here the person is in the middle of something. */
const BUSY = 'input:not([type=checkbox], [type=radio], [type=range]), textarea, [role=dialog]';

/**
 * One line above the page about what has come: an answer from support, a model that has learned. It is
 * told once in a visit and between two actions; the home page lists the same news until it is opened.
 */
@Component({
  selector: 'app-news-bar',
  imports: [MatButtonModule, RouterLink, TranslocoPipe],
  host: { '[class.open]': 'shown() !== null' },
  template: `
    <p role="status">
      @if (shown(); as n) {
        {{ n.key | transloco: n.params }}.
        <span class="cdk-visually-hidden">{{
          (hasKeys() ? 'news.how' : 'news.where') | transloco
        }}</span>
      }
    </p>
    @if (shown(); as n) {
      <a mat-flat-button [routerLink]="n.path" [attr.data-key]="hasKeys() ? key : null">{{
        'news.open' | transloco
      }}</a>
      <button mat-button type="button" (click)="shown.set(null)">
        {{ 'news.later' | transloco }}
      </button>
    }
  `,
  styleUrl: './news-bar.scss',
})
export class NewsBar {
  private readonly news = inject(News);
  private readonly router = inject(Router);
  private readonly narrator = inject(Narrator);
  private readonly voice = inject(VoiceControlService);
  private readonly document = inject(DOCUMENT);
  private readonly pause = inject(NEWS_PAUSE_MS);
  private readonly isTouch = inject(TOUCH_ONLY);

  protected readonly key = NEWS_KEY;
  protected readonly shown = this.news.shown;
  protected readonly hasKeys = computed(() => this.narrator.mode() === 'all' && !this.isTouch);
  /** What the home page has listed when it opened. */
  private listed: readonly string[] | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    effect(() => {
      this.news.all();
      this.plan();
    });
    this.router.events
      .pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.shown.set(null);
        this.listed = null;
        this.plan();
      });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  private plan(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.tell(), this.pause);
  }

  private tell(): void {
    const here = this.router.url.split(/[?#]/)[0];
    const told = loadTold();
    // The home page tells its own list; only what comes later is told here.
    const listed = here === '/' ? (this.listed ??= this.news.all().map((n) => n.id)) : [];
    const next = this.news.all().find((n) => ![...told, ...listed].includes(n.id));
    if (!next || this.shown() || here === next.path || this.isBusy()) {
      return;
    }
    saveTold([...told, next.id]);
    this.shown.set(next);
  }

  private isBusy(): boolean {
    return (
      this.voice.dictating() !== null ||
      !!this.document.activeElement?.closest(BUSY) ||
      this.document.querySelector('[role=dialog]') !== null
    );
  }
}

function loadTold(): string[] {
  try {
    return JSON.parse(sessionStorage.getItem(TOLD_KEY) ?? '[]') ?? [];
  } catch {
    return [];
  }
}

function saveTold(told: readonly string[]): void {
  try {
    sessionStorage.setItem(TOLD_KEY, JSON.stringify(told));
  } catch {
    // Storage may be blocked (private mode): then the news is told again after a reload.
  }
}
