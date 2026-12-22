import { Computer, TrainedModel, TrainingJob } from '../app/core/training/training.models';

/** Sample training service answers shared by the tests. */
export const JOB: TrainingJob = {
  id: 'j1',
  datasetId: 'd1',
  datasetName: 'Гроші',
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
  labels: ['uah-100', 'uah-500'],
  metrics: { map50: 0.82, map50To95: 0.51, precision: 0.9, recall: 0.75 },
  hasBlob: true,
  published: false,
  createdAt: '2026-12-10T11:00:00Z',
  publishedAt: null,
  mine: true,
  sharedAt: null,
};

export const LAPTOP: Computer = {
  id: 'c1',
  name: 'Ноутбук',
  place: 'OwnComputer',
  online: true,
  connectedAt: '2026-12-22T10:00:00Z',
  lastSeenAt: '2026-12-22T11:00:00Z',
};
