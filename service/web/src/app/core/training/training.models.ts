import { ItemCounts } from './model-quality';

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

/** A dataset that is ready to train on. */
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
  f1: number;
}

/** What a model is for (ModelPurpose in the training service). */
export const PURPOSES = ['General', 'Kitchen', 'Home', 'Yard', 'Shop'] as const;
export type ModelPurpose = (typeof PURPOSES)[number];

/** Limits of ModelCard in the training service. */
export const MAX_MODEL_NAME = 60;
export const MAX_AUTHOR = 50;

export interface ClassQuality extends ItemCounts {
  /** 0..1 */
  ap50: number;
}

/** What a model finds and mistakes on photos it did not learn from. */
export interface ModelEvaluation {
  /** 0..1: from this certainty on the device speaks. */
  threshold: number;
  photos: number;
  map75: number;
  /** One per label of the model. */
  classes: ClassQuality[];
  /** The counts of all classes together at other certainties, ascending. */
  curve: { threshold: number; found: number; named: number }[];
  confusions: { label: string; namedAs: string; count: number }[];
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
  /** What the model will be called. */
  modelName: string;
  purpose: ModelPurpose;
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
  name: string;
  purpose: ModelPurpose;
  /** The name its owner signed the model with; others get it only while the model is shared. */
  author: string | null;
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
  /** Right and finds often enough to be given to other people. */
  goodEnough: boolean;
  /** An admin took it away from everybody and says why; only its owner and admins see this. */
  takenDownReason?: string | null;
}

/** The longest reason (ModelVersion in the training service). */
export const MAX_REASON = 300;

/** From these shares on the owner can release a model (ModelVersion in the training service). */
export const MIN_PRECISION = 0.7;
export const MIN_RECALL = 0.5;

export interface ModelDetails {
  model: TrainedModel;
  /** `null` for models trained before the counts were kept. */
  evaluation: ModelEvaluation | null;
}

/** Defaults and limits of the training service (TrainingService.DefaultEpochs, TrainingJob.MaxEpochs). */
export const DEFAULT_EPOCHS = 100;
export const MAX_EPOCHS = 300;

export function isActive(job: TrainingJob): boolean {
  return job.status === 'Queued' || job.status === 'Running';
}
