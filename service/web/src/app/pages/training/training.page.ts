import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { TranslocoPipe } from '@jsverse/transloco';
import { TrainingApi } from '../../core/training/training-api';
import { trainingErrorKey } from '../../core/training/training-errors';
import {
  DEFAULT_EPOCHS,
  MAX_EPOCHS,
  MAX_MODEL_NAME,
  ModelPurpose,
  PURPOSES,
  TrainableDataset,
  TrainingJob,
  TrainingPlace,
} from '../../core/training/training.models';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';

interface Message {
  key: string;
  params?: Record<string, unknown>;
}

/** Reviewed datasets to train on, and the training runs so far (`/training`). */
@Component({
  selector: 'app-training-page',
  imports: [
    RouterLink,
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    TranslocoPipe,
    LocalDatePipe,
  ],
  templateUrl: './training.page.html',
  styleUrl: './training.page.scss',
})
export class TrainingPage implements OnInit {
  private readonly api = inject(TrainingApi);
  private readonly router = inject(Router);

  protected readonly maxEpochs = MAX_EPOCHS;
  protected readonly datasets = signal<TrainableDataset[] | null>(null);
  protected readonly jobs = signal<TrainingJob[]>([]);
  protected readonly place = signal<TrainingPlace | null>(null);
  protected readonly error = signal<Message | null>(null);
  protected readonly busy = signal<string | null>(null);
  protected readonly purposes = PURPOSES;
  protected readonly maxName = MAX_MODEL_NAME;
  /** The model to make of each dataset, by dataset id. */
  protected readonly plans: Record<
    string,
    { name: string; purpose: ModelPurpose; epochs: number }
  > = {};

  async ngOnInit(): Promise<void> {
    // Only a hint: the page works without it.
    this.api.place().then(
      (place) => this.place.set(place),
      () => undefined,
    );
    try {
      const [datasets, jobs] = await Promise.all([this.api.datasets(), this.api.jobs()]);
      for (const d of datasets) {
        this.plans[d.id] = {
          name: d.name.slice(0, MAX_MODEL_NAME),
          purpose: 'General',
          epochs: DEFAULT_EPOCHS,
        };
      }
      this.datasets.set(datasets);
      this.jobs.set(jobs);
    } catch (e) {
      this.error.set({ key: trainingErrorKey(e) });
    }
  }

  protected async start(dataset: TrainableDataset): Promise<void> {
    // The button stays focusable while it waits, so it still gets clicks.
    if (this.busy() !== null) {
      return;
    }
    const plan = this.plans[dataset.id];
    const epochs = Number(plan.epochs);
    if (!Number.isInteger(epochs) || epochs < 1 || epochs > MAX_EPOCHS) {
      this.error.set({ key: 'training.epochsRange', params: { max: MAX_EPOCHS } });
      return;
    }
    this.error.set(null);
    this.busy.set(dataset.id);
    try {
      const job = await this.api.start(dataset.id, { ...plan, name: plan.name.trim(), epochs });
      await this.router.navigate(['/training/jobs', job.id]);
    } catch (e) {
      this.error.set({ key: trainingErrorKey(e) });
    } finally {
      this.busy.set(null);
    }
  }
}
