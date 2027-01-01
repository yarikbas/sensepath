import {
  Component,
  DestroyRef,
  InjectionToken,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { TrainingApi } from '../../core/training/training-api';
import { jobFailureKey, trainingErrorKey } from '../../core/training/training-errors';
import { TrainingJob, isActive } from '../../core/training/training.models';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { Confirm } from '../../core/ui/confirm';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { PageError } from '../../core/ui/page-error';

/** How often a running job is fetched again. */
export const TRAINING_POLL_MS = new InjectionToken<number>('TRAINING_POLL_MS', {
  factory: () => 3000,
});

const CHART_WIDTH = 600;
const CHART_HEIGHT = 200;

/** One training run: progress, a live chart of loss and mAP, the result (`/training/jobs/:id`). */
@Component({
  selector: 'app-job-page',
  imports: [PageError, RouterLink, MatButtonModule, TranslocoPipe, LocalDatePipe],
  templateUrl: './job.page.html',
  styleUrl: './job.page.scss',
})
export class JobPage implements OnInit {
  private readonly api = inject(TrainingApi);
  private readonly confirm = inject(Confirm);
  private readonly i18n = inject(TranslocoService);
  private readonly focus = injectFocusAfterRender();
  private readonly pollMs = inject(TRAINING_POLL_MS);
  private pollTimer: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;

  readonly id = input.required<string>();

  protected readonly width = CHART_WIDTH;
  protected readonly height = CHART_HEIGHT;
  protected readonly job = signal<TrainingJob | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly active = computed(() => {
    const job = this.job();
    return job !== null && isActive(job);
  });
  protected readonly failureKey = computed(() => jobFailureKey(this.job()?.error ?? null));

  /** Points for the SVG chart: mAP on a 0..1 scale, loss scaled to its own maximum. */
  protected readonly lines = computed(() => {
    const job = this.job();
    if (!job || job.history.length === 0) {
      return null;
    }
    const maxLoss = Math.max(...job.history.map((p) => p.loss), 1e-9);
    const x = (epoch: number) =>
      job.epochs <= 1 ? 0 : ((epoch - 1) / (job.epochs - 1)) * CHART_WIDTH;
    const y = (value: number) => CHART_HEIGHT - value * CHART_HEIGHT;
    return {
      map: job.history.map((p) => `${x(p.epoch)},${y(p.map50)}`).join(' '),
      loss: job.history.map((p) => `${x(p.epoch)},${y(p.loss / maxLoss)}`).join(' '),
    };
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      clearTimeout(this.pollTimer);
    });
  }

  async ngOnInit(): Promise<void> {
    try {
      this.show(await this.api.job(this.id()));
      // The "start" button or the link that led here is gone: continue from the heading.
      this.focus('h1');
    } catch (e) {
      this.error.set(trainingErrorKey(e));
    }
  }

  protected percent(value: number): number {
    return Math.round(value * 100);
  }

  protected loss(value: number): string {
    return value.toLocaleString(this.i18n.getActiveLang(), {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  protected async cancel(): Promise<void> {
    // The button stays focusable while it waits, so it still gets clicks.
    if (this.busy()) {
      return;
    }
    const sure = await this.confirm.ask({
      title: 'training.confirmCancel',
      text: 'training.confirmCancelText',
      action: 'training.cancel',
      danger: 'stops',
    });
    if (!sure) {
      return;
    }
    this.busy.set(true);
    try {
      this.show(await this.api.cancel(this.id()));
    } catch (e) {
      this.error.set(trainingErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }

  /** While the job is queued or running it is fetched again; a failed refresh just tries later. */
  private show(job: TrainingJob): void {
    this.job.set(job);
    clearTimeout(this.pollTimer);
    if (this.destroyed || !isActive(job)) {
      return;
    }
    this.pollTimer = setTimeout(async () => {
      try {
        const fresh = await this.api.job(this.id());
        // What was asked before a cancel may come after it.
        if (!this.destroyed && this.job() === job) {
          this.show(fresh);
        }
      } catch {
        if (!this.destroyed && this.job() === job) {
          this.show(job);
        }
      }
    }, this.pollMs);
  }
}
