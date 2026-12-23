import { Component, OnInit, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../../core/auth/auth.service';
import { TrainingApi } from '../../core/training/training-api';
import { trainingErrorKey } from '../../core/training/training-errors';
import { TrainedModel } from '../../core/training/training.models';
import { Confirm } from '../../core/ui/confirm';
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
  private readonly confirm = inject(Confirm);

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

  protected publish(model: TrainedModel): Promise<void> {
    return this.change(model, () => this.api.publish(model.id));
  }

  protected async unpublish(model: TrainedModel): Promise<void> {
    const sure = await this.confirm.ask({
      title: 'models.confirmUnpublish',
      text: 'models.confirmUnpublishText',
      action: 'models.unpublish',
      params: { name: model.datasetName, version: model.version },
    });
    if (sure) {
      await this.change(model, () => this.api.unpublish(model.id));
    }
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
