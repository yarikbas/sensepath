/** Shapes of the training service API (through the gateway at /api/training). */

export const TRAINING_API = '/api/training';

export type JobStatus = 'Queued' | 'Running' | 'Succeeded' | 'Failed' | 'Cancelled';

/** `RemoteServer` is connected by an admin and trains for everyone; `OwnComputer` trains only for its owner. */
export type TrainingPlace = 'RemoteServer' | 'OwnComputer';

/** A computer that runs the training program and takes jobs from the site. */
export interface Computer {
  id: string;
  name: string;
  place: TrainingPlace;
  online: boolean;
  connectedAt: string;
  lastSeenAt: string | null;
}

/** The key is shown only once: the service keeps just its hash. */
export interface ConnectedComputer {
  id: string;
  name: string;
  place: TrainingPlace;
  key: string;
}

/** A dataset an admin approved; it can be trained on. */
export interface TrainableDataset {
  id: string;
  name: string;
  labels: string[];
  imageCount: number;
  annotationCount: number;
  readyAt: string;
}

export interface ModelMetrics {
  /** All 0..1. */
  map50: number;
  map50To95: number;
  precision: number;
  recall: number;
}

export interface EpochPoint {
  epoch: number;
  loss: number;
  map50: number;
}

export interface TrainingJob {
  id: string;
  datasetId: string;
  datasetName: string;
  status: JobStatus;
  epoch: number;
  epochs: number;
  /** 0..1 */
  progress: number;
  place: TrainingPlace;
  worker: string | null;
  /** The machine's own error text; only for admins and for trainings on the user's own computer. */
  error: string | null;
  metrics: ModelMetrics | null;
  modelId: string | null;
  history: EpochPoint[];
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface TrainedModel {
  id: string;
  datasetId: string;
  datasetName: string;
  version: number;
  labels: string[];
  metrics: ModelMetrics;
  hasBlob: boolean;
  published: boolean;
  createdAt: string;
  publishedAt: string | null;
  /** Trained on the current user's dataset, so sharing it is their choice. */
  mine: boolean;
  /** When the owner agreed that everyone may use the model; `null`: only the owner may. */
  sharedAt: string | null;
}

/** Defaults and limits of the training service (TrainingService.DefaultEpochs, TrainingJob.MaxEpochs). */
export const DEFAULT_EPOCHS = 100;
export const MAX_EPOCHS = 300;

export function isActive(job: TrainingJob): boolean {
  return job.status === 'Queued' || job.status === 'Running';
}
