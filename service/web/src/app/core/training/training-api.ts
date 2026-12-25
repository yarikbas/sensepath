import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  Computer,
  ConnectedComputer,
  ModelDetails,
  ModelPurpose,
  TRAINING_API,
  TrainableDataset,
  TrainedModel,
  TrainingJob,
  TrainingPlace,
} from './training.models';

/** Typed client of the training service (through the gateway). */
@Injectable({ providedIn: 'root' })
export class TrainingApi {
  private readonly http = inject(HttpClient);

  datasets(): Promise<TrainableDataset[]> {
    return firstValueFrom(this.http.get<TrainableDataset[]>(`${TRAINING_API}/datasets`));
  }

  start(
    datasetId: string,
    model: { epochs: number; name: string; purpose: ModelPurpose },
  ): Promise<TrainingJob> {
    return firstValueFrom(
      this.http.post<TrainingJob>(`${TRAINING_API}/jobs`, { datasetId, ...model }),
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

  /** Admin: how many models are not published yet; the list of models has only the last ones. */
  async waitingModels(): Promise<number> {
    const { count } = await firstValueFrom(
      this.http.get<{ count: number }>(`${TRAINING_API}/models/waiting`),
    );
    return count;
  }

  model(id: string): Promise<ModelDetails> {
    return firstValueFrom(this.http.get<ModelDetails>(`${TRAINING_API}/models/${id}`));
  }

  rename(id: string, name: string, purpose: ModelPurpose): Promise<TrainedModel> {
    return firstValueFrom(
      this.http.put<TrainedModel>(`${TRAINING_API}/models/${id}`, { name, purpose }),
    );
  }

  publish(id: string): Promise<TrainedModel> {
    return firstValueFrom(this.http.post<TrainedModel>(`${TRAINING_API}/models/${id}/publish`, {}));
  }

  /** The owner lets everyone use the model and see who made it. */
  share(id: string, author: string): Promise<TrainedModel> {
    return firstValueFrom(
      this.http.post<TrainedModel>(`${TRAINING_API}/models/${id}/share`, { author }),
    );
  }

  /** Only the owner may use the model again. */
  unshare(id: string): Promise<TrainedModel> {
    return firstValueFrom(this.http.post<TrainedModel>(`${TRAINING_API}/models/${id}/unshare`, {}));
  }

  unpublish(id: string): Promise<TrainedModel> {
    return firstValueFrom(
      this.http.post<TrainedModel>(`${TRAINING_API}/models/${id}/unpublish`, {}),
    );
  }

  /** Where the user's models are trained. */
  async place(): Promise<TrainingPlace> {
    const preferences = await firstValueFrom(
      this.http.get<{ place: TrainingPlace }>(`${TRAINING_API}/preferences`),
    );
    return preferences.place;
  }

  async choosePlace(place: TrainingPlace): Promise<void> {
    await firstValueFrom(this.http.put(`${TRAINING_API}/preferences`, { place }));
  }

  computers(): Promise<Computer[]> {
    return firstValueFrom(this.http.get<Computer[]>(`${TRAINING_API}/computers`));
  }

  connectComputer(name: string, place: TrainingPlace): Promise<ConnectedComputer> {
    return firstValueFrom(
      this.http.post<ConnectedComputer>(`${TRAINING_API}/computers`, { name, place }),
    );
  }

  async disconnectComputer(id: string): Promise<void> {
    await firstValueFrom(this.http.delete(`${TRAINING_API}/computers/${id}`));
  }
}
