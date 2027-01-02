import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { TrainingApi } from '../../core/training/training-api';
import { trainingErrorKey } from '../../core/training/training-errors';
import {
  MAX_REASON,
  MIN_PRECISION,
  MIN_RECALL,
  TrainedModel,
} from '../../core/training/training.models';
import { injectFocusAfterRender } from '../../core/ui/focus';
import { PageError } from '../../core/ui/page-error';

/** Released models (`/admin/models`): an admin takes a bad one away from everybody and says why. */
@Component({
  selector: 'app-admin-models-page',
  imports: [PageError, RouterLink, MatButtonModule, TranslocoPipe, LocalDatePipe],
  templateUrl: './admin-models.page.html',
  styleUrl: './admin-models.page.scss',
})
export class AdminModelsPage implements OnInit {
  private readonly api = inject(TrainingApi);
  private readonly focus = injectFocusAfterRender();

  protected readonly maxReason = MAX_REASON;
  private readonly all = signal<TrainedModel[] | null>(null);
  protected readonly loaded = computed(() => this.all() !== null);
  protected readonly released = computed(() => (this.all() ?? []).filter((m) => m.published));
  protected readonly takenDown = computed(() =>
    (this.all() ?? []).filter((m) => !m.published && m.takenDownReason),
  );
  /** The model for which a reason is being written. */
  protected readonly asking = signal<string | null>(null);
  protected readonly reason = signal('');
  protected readonly busy = signal(false);
  protected readonly status = signal<{ key: string; name: string } | null>(null);
  protected readonly error = signal<string | null>(null);

  protected readonly threshold = {
    precision: MIN_PRECISION * 100,
    recall: MIN_RECALL * 100,
  };

  async ngOnInit(): Promise<void> {
    try {
      this.all.set(await this.api.models());
    } catch (e) {
      this.error.set(trainingErrorKey(e));
    }
  }

  protected percent(value: number): number {
    return Math.round(value * 100);
  }

  protected ask(model: TrainedModel): void {
    this.asking.set(model.id);
    this.reason.set('');
    this.error.set(null);
    this.focus('textarea');
  }

  protected cancel(): void {
    const id = this.asking();
    this.asking.set(null);
    this.focus(`[data-model="${id}"] .take-down`);
  }

  protected async takeDown(model: TrainedModel): Promise<void> {
    const reason = this.reason().trim();
    if (!reason) {
      this.error.set('trainingErrors.InvalidReason');
      this.focus('textarea');
      return;
    }
    await this.change(
      () => 'adminModels.takenDown',
      model,
      () => this.api.takeDown(model.id, reason),
    );
  }

  protected giveBack(model: TrainedModel): Promise<void> {
    // Its author may have taken the model back meanwhile: then only the ban is lifted.
    return this.change(
      (now) => (now.published ? 'adminModels.givenBack' : 'adminModels.freed'),
      model,
      () => this.api.publish(model.id),
    );
  }

  private async change(
    done: (now: TrainedModel) => string,
    model: TrainedModel,
    call: () => Promise<TrainedModel>,
  ): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.status.set(null);
    try {
      const now = await call();
      this.all.update((all) => all!.map((m) => (m.id === now.id ? now : m)));
      this.asking.set(null);
      this.status.set({ key: done(now), name: model.name });
      this.focus('[role="status"]');
    } catch (e) {
      this.error.set(trainingErrorKey(e));
    } finally {
      this.busy.set(false);
    }
  }
}
