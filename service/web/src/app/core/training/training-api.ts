import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { TRAINING_API, TrainableDataset, TrainedModel, TrainingJob } from './training.models';

/** Typed client of the training service (through the gateway). */
@Injectable({ providedIn: 'root' })
export class TrainingApi {
  private readonly http = inject(HttpClient);

  datasets(): Promise<TrainableDataset[]> {
    return firstValueFrom(this.http.get<TrainableDataset[]>(`${TRAINING_API}/datasets`));
  }

  start(datasetId: string, epochs: number): Promise<TrainingJob> {
    return firstValueFrom(
      this.http.post<TrainingJob>(`${TRAINING_API}/jobs`, { datasetId, epochs }),
    );
  }

  jobs(): Promise<TrainingJob[]> {
    return firstValueFrom(this.http.get<TrainingJob[]>(`${TRAINING_API}/jobs`));
  }

  job(id: string): Promise<TrainingJob> {
    return firstValueFrom(this.http.get<TrainingJob>(`${TRAINING_API}/jobs/${id}`));
  }

  cancel(id: string): Promise<TrainingJob> {
    return firstValueFrom(this.http.post<TrainingJob>(`${TRAINING_API}/jobs/${id}/cancel`, {}));
  }

  models(): Promise<TrainedModel[]> {
    return firstValueFrom(this.http.get<TrainedModel[]>(`${TRAINING_API}/models`));
  }

  publish(id: string): Promise<TrainedModel> {
    return firstValueFrom(this.http.post<TrainedModel>(`${TRAINING_API}/models/${id}/publish`, {}));
  }

  unpublish(id: string): Promise<TrainedModel> {
    return firstValueFrom(
      this.http.post<TrainedModel>(`${TRAINING_API}/models/${id}/unpublish`, {}),
    );
  }
}
