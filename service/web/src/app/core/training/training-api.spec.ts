import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TrainingApi } from './training-api';
import { TrainableDataset } from './training.models';
import { JOB, MODEL } from '../../../testing/training';

describe('TrainingApi', () => {
  let api: TrainingApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(TrainingApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists datasets ready for training', async () => {
    const ready: TrainableDataset[] = [
      {
        id: 'd1',
        name: 'Гроші',
        labels: ['uah-100'],
        imageCount: 20,
        annotationCount: 31,
        readyAt: '2026-12-10T09:00:00Z',
      },
    ];
    const result = api.datasets();

    http.expectOne('/api/training/datasets').flush(ready);

    expect(await result).toEqual(ready);
  });

  it('starts a job with the chosen number of epochs', async () => {
    const result = api.start('d1', 50);

    const req = http.expectOne('/api/training/jobs');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ datasetId: 'd1', epochs: 50 });
    req.flush(JOB);

    expect(await result).toEqual(JOB);
  });

  it('reads, lists and cancels jobs', async () => {
    const list = api.jobs();
    http.expectOne('/api/training/jobs').flush([JOB]);
    expect(await list).toEqual([JOB]);

    const one = api.job('j1');
    http.expectOne('/api/training/jobs/j1').flush(JOB);
    expect(await one).toEqual(JOB);

    const cancelled = api.cancel('j1');
    const req = http.expectOne('/api/training/jobs/j1/cancel');
    expect(req.request.method).toBe('POST');
    req.flush({ ...JOB, status: 'Cancelled' });
    expect((await cancelled).status).toBe('Cancelled');
  });

  it('lists, publishes and unpublishes models', async () => {
    const list = api.models();
    http.expectOne('/api/training/models').flush([MODEL]);
    expect(await list).toEqual([MODEL]);

    const published = api.publish('m1');
    const pub = http.expectOne('/api/training/models/m1/publish');
    expect(pub.request.method).toBe('POST');
    pub.flush({ ...MODEL, published: true });
    expect((await published).published).toBe(true);

    const unpublished = api.unpublish('m1');
    http.expectOne('/api/training/models/m1/unpublish').flush(MODEL);
    expect((await unpublished).published).toBe(false);
  });
});
