import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TrainingApi } from './training-api';
import { TrainableDataset } from './training.models';
import { JOB, LAPTOP, MODEL } from '../../../testing/training';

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
    const result = api.start('d1', { epochs: 50, name: 'Каса', purpose: 'Shop' });

    const req = http.expectOne('/api/training/jobs');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      datasetId: 'd1',
      epochs: 50,
      name: 'Каса',
      purpose: 'Shop',
    });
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

  it('lists models, takes one down with a reason and gives it back', async () => {
    const list = api.models();
    http.expectOne('/api/training/models').flush([MODEL]);
    expect(await list).toEqual([MODEL]);

    const published = api.publish('m1');
    const pub = http.expectOne('/api/training/models/m1/publish');
    expect(pub.request.method).toBe('POST');
    pub.flush({ ...MODEL, published: true });
    expect((await published).published).toBe(true);

    const down = api.takeDown('m1', 'Плутає речі');
    const reason = http.expectOne('/api/training/models/m1/unpublish');
    expect(reason.request.body).toEqual({ reason: 'Плутає речі' });
    reason.flush({ ...MODEL, takenDownReason: 'Плутає речі' });
    expect((await down).takenDownReason).toBe('Плутає речі');
  });

  it('shares a model with everyone and takes it back', async () => {
    const shared = api.share('m1', 'Олена');
    const request = http.expectOne('/api/training/models/m1/share');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ author: 'Олена' });
    request.flush({ ...MODEL, sharedAt: '2026-12-22T12:00:00Z' });
    expect((await shared).sharedAt).toBe('2026-12-22T12:00:00Z');

    const unshared = api.unshare('m1');
    http.expectOne('/api/training/models/m1/unshare').flush(MODEL);
    expect((await unshared).sharedAt).toBeNull();
  });

  it('reads and saves where models are trained', async () => {
    const place = api.place();
    http.expectOne('/api/training/preferences').flush({ place: 'RemoteServer' });
    expect(await place).toBe('RemoteServer');

    const saved = api.choosePlace('OwnComputer');
    const request = http.expectOne('/api/training/preferences');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ place: 'OwnComputer' });
    request.flush({ place: 'OwnComputer' });
    await saved;
  });

  it('lists, connects and disconnects computers', async () => {
    const list = api.computers();
    http.expectOne('/api/training/computers').flush([LAPTOP]);
    expect(await list).toEqual([LAPTOP]);

    const connected = api.connectComputer('Ноутбук', 'OwnComputer');
    const post = http.expectOne('/api/training/computers');
    expect(post.request.method).toBe('POST');
    expect(post.request.body).toEqual({ name: 'Ноутбук', place: 'OwnComputer' });
    post.flush({ id: 'c1', name: 'Ноутбук', place: 'OwnComputer', key: 'abc' });
    expect((await connected).key).toBe('abc');

    const gone = api.disconnectComputer('c1');
    const remove = http.expectOne('/api/training/computers/c1');
    expect(remove.request.method).toBe('DELETE');
    remove.flush(null);
    await gone;
  });
});
