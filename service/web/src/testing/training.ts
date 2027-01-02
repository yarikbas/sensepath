import {
  Computer,
  ModelEvaluation,
  TrainedModel,
  TrainingJob,
} from '../app/core/training/training.models';

/** Sample training service answers shared by the tests. */
export const JOB: TrainingJob = {
  id: 'j1',
  datasetId: 'd1',
  datasetName: 'Гроші',
  modelName: 'Гривні',
  purpose: 'Shop',
  status: 'Running',
  epoch: 2,
  epochs: 10,
  progress: 0.2,
  place: 'RemoteServer',
  worker: 'local-gtx1050',
  error: null,
  metrics: null,
  modelId: null,
  history: [
    { epoch: 1, loss: 3.1, map50: 0.1 },
    { epoch: 2, loss: 2.4, map50: 0.25 },
  ],
  createdAt: '2026-12-10T10:00:00Z',
  startedAt: '2026-12-10T10:01:00Z',
  finishedAt: null,
};

export const MODEL: TrainedModel = {
  id: 'm1',
  datasetId: 'd1',
  datasetName: 'Гроші',
  version: 3,
  name: 'Гривні',
  purpose: 'Shop',
  author: null,
  labels: ['uah-100', 'uah-500'],
  metrics: { map50: 0.82, map50To95: 0.51, precision: 0.9, recall: 0.75, f1: 0.82 },
  hasBlob: true,
  published: false,
  createdAt: '2026-12-10T11:00:00Z',
  publishedAt: null,
  mine: true,
  sharedAt: null,
  goodEnough: true,
};

export const EVALUATION: ModelEvaluation = {
  threshold: 0.5,
  photos: 40,
  map75: 0.55,
  classes: [
    { label: 'uah-100', objects: 40, found: 36, named: 38, ap50: 0.95 },
    { label: 'uah-500', objects: 20, found: 9, named: 12, ap50: 0.48 },
    { label: 'uah-1000', objects: 0, found: 0, named: 0, ap50: 0 },
  ],
  curve: [
    { threshold: 0.4, found: 50, named: 60 },
    { threshold: 0.5, found: 45, named: 50 },
    { threshold: 0.9, found: 10, named: 10 },
  ],
  confusions: [{ label: 'uah-500', namedAs: 'uah-100', count: 2 }],
};

export const LAPTOP: Computer = {
  id: 'c1',
  name: 'Ноутбук',
  place: 'OwnComputer',
  online: true,
  connectedAt: '2026-12-22T10:00:00Z',
  lastSeenAt: '2026-12-22T11:00:00Z',
};
