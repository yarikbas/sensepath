import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { TrainingApi } from '../../core/training/training-api';
import { trainingErrorKey } from '../../core/training/training-errors';
import { MIN_PRECISION, MIN_RECALL, TrainedModel } from '../../core/training/training.models';
import { QualityMeter } from '../quality/quality-meter';
import { ModelBadge } from './model-badge';
import { PageError } from '../../core/ui/page-error';

/** Trained models, the newest first (`/models`). Everything about one of them is on its own page. */
@Component({
  selector: 'app-models-page',
  imports: [
    PageError,
    RouterLink,
    MatButtonModule,
    TranslocoPipe,
    LocalDatePipe,
    ModelBadge,
    QualityMeter,
  ],
  templateUrl: './models.page.html',
  styleUrl: './models.page.scss',
})
export class ModelsPage implements OnInit {
  private readonly api = inject(TrainingApi);

  protected readonly minPrecision = MIN_PRECISION;
  protected readonly minRecall = MIN_RECALL;
  protected readonly models = signal<TrainedModel[] | null>(null);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.models.set(await this.api.models());
    } catch (e) {
      this.error.set(trainingErrorKey(e));
    }
  }
}
