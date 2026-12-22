import { Component, OnInit, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { TrainingApi } from '../../core/training/training-api';
import { trainingErrorKey } from '../../core/training/training-errors';
import { TrainedModel } from '../../core/training/training.models';
import { LocalDatePipe } from '../../core/i18n/local-date.pipe';

/**
 * Trained model versions with their quality (`/models`). Admins publish them for devices; the
 * owner of the dataset decides whether other people may use the model.
 */
@Component({
  selector: 'app-models-page',
  imports: [MatButtonModule, TranslocoPipe, LocalDatePipe],
  templateUrl: './models.page.html',
  styleUrl: './models.page.scss',
})
export class ModelsPage implements OnInit {
  private readonly api = inject(TrainingApi);

  protected readonly isAdmin = inject(AuthService).hasAnyRole(['admin']);
  protected readonly models = signal<TrainedModel[] | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal<string | null>(null);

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

  protected setPublished(model: TrainedModel, publish: boolean): Promise<void> {
    return this.change(model, () =>
      publish ? this.api.publish(model.id) : this.api.unpublish(model.id),
    );
  }

  protected setShared(model: TrainedModel, shared: boolean): Promise<void> {
    return this.change(model, () => this.api.share(model.id, shared));
  }

  private async change(model: TrainedModel, call: () => Promise<TrainedModel>): Promise<void> {
    this.busy.set(model.id);
    this.error.set(null);
    try {
      const updated = await call();
      this.models.update((list) => list?.map((m) => (m.id === updated.id ? updated : m)) ?? null);
    } catch (e) {
      this.error.set(trainingErrorKey(e));
    } finally {
      this.busy.set(null);
    }
  }
}
