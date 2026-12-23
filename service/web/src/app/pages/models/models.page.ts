import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';
import { TrainingApi } from '../../core/training/training-api';
import { trainingErrorKey } from '../../core/training/training-errors';
import { TrainedModel } from '../../core/training/training.models';

/** More models at once are too many to listen to. */
const AT_ONCE = 5;

/** Trained models, the newest first (`/models`). Everything about one of them is on its own page. */
@Component({
  selector: 'app-models-page',
  imports: [RouterLink, MatButtonModule, TranslocoPipe, LocalDatePipe],
  templateUrl: './models.page.html',
  styleUrl: './models.page.scss',
})
export class ModelsPage implements OnInit {
  private readonly api = inject(TrainingApi);
  private readonly most = signal(AT_ONCE);

  protected readonly models = signal<TrainedModel[] | null>(null);
  protected readonly shown = computed(() => this.models()?.slice(0, this.most()) ?? []);
  protected readonly hidden = computed(() => (this.models()?.length ?? 0) - this.shown().length);
  protected readonly error = signal<string | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.models.set(await this.api.models());
    } catch (e) {
      this.error.set(trainingErrorKey(e));
    }
  }

  protected percent(value: number): number {
    return Math.round(value * 100);
  }

  protected more(): void {
    this.most.update((n) => n + AT_ONCE);
  }
}
