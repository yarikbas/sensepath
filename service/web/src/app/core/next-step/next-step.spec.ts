import { TestBed } from '@angular/core/testing';
import { fakeAuth } from '../../../testing/auth';
import { AuthService } from '../auth/auth.service';
import { BillingApi } from '../billing/billing-api';
import { CatalogApi } from '../catalog/catalog-api';
import { DevicesApi } from '../devices/devices-api';
import { TrainingApi } from '../training/training-api';
import { CONFIG, CONFIGURATION, DEVICE, PACKAGE } from '../../../testing/devices';
import { NextStep } from './next-step';

describe('NextStep', () => {
  let auth: ReturnType<typeof fakeAuth>;
  const training = { jobs: vi.fn() };
  const item = { id: 'i1', name: 'Мої ключі', kind: 'personal', status: 'Ready' };
  const loaded = {
    ...PACKAGE,
    configurationId: 'c1',
    configurationName: 'Дім',
    configurationRevision: 2,
    personalItems: [],
  };
  const billing = { account: vi.fn() };
  const devices = {
    packages: vi.fn(),
    devices: vi.fn(),
    configurations: vi.fn(),
    config: vi.fn(),
    personalItems: vi.fn(),
    deliveries: vi.fn(),
  };
  const catalog = { listDatasets: vi.fn(), listImages: vi.fn() };

  /** Everything is done; each test takes something away. */
  beforeEach(() => {
    auth = fakeAuth('user', 'helper');
    training.jobs.mockResolvedValue([{ id: 'j1', datasetId: 'd1', status: 'Succeeded' }]);
    billing.account.mockResolvedValue({ status: 'trial' });
    devices.packages.mockResolvedValue([loaded]);
    devices.devices.mockResolvedValue([{ ...DEVICE, installedPackageId: 'p1' }]);
    devices.configurations.mockResolvedValue([CONFIGURATION]);
    devices.config.mockResolvedValue(CONFIG);
    devices.personalItems.mockResolvedValue([]);
    devices.deliveries.mockResolvedValue([]);
    catalog.listDatasets.mockResolvedValue({ items: [item] });
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useFactory: () => auth },
        { provide: TrainingApi, useValue: training },
        { provide: BillingApi, useValue: billing },
        { provide: DevicesApi, useValue: devices },
        { provide: CatalogApi, useValue: catalog },
      ],
    });
  });

  const find = () => TestBed.inject(NextStep).find();

  it('sends a guest to registration without asking the services', async () => {
    auth = fakeAuth();
    billing.account.mockClear();
    expect(await find()).toEqual({ step: 'guest', page: 'register', path: '/register' });
    expect(billing.account).not.toHaveBeenCalled();
  });

  it('has nothing more to advise when everything is done', async () => {
    expect((await find()).step).toBe('done');
  });

  it('starts with the subscription, without which nothing else works', async () => {
    billing.account.mockResolvedValue({ status: 'expired' });
    devices.configurations.mockResolvedValue([]);
    expect(await find()).toEqual({ step: 'expired', page: 'billing', path: '/billing?part=pay' });
  });

  it('leads to the first configuration', async () => {
    devices.configurations.mockResolvedValue([]);
    devices.packages.mockResolvedValue([]);
    devices.devices.mockResolvedValue([]);
    expect(await find()).toEqual({
      step: 'configuration',
      page: 'configurationNew',
      path: '/configurations/new',
    });
  });

  it('then to a connected device', async () => {
    devices.devices.mockResolvedValue([{ ...DEVICE, revoked: true, installedPackageId: 'p1' }]);
    expect(await find()).toEqual({
      step: 'device',
      page: 'device',
      path: '/device?part=connect',
    });
  });

  it('then to the item that has not enough photos, counting how many are missing', async () => {
    catalog.listDatasets.mockResolvedValue({ items: [{ ...item, status: 'Draft' }] });
    catalog.listImages.mockResolvedValue([{ status: 'Processed' }, { status: 'Rejected' }]);
    expect(await find()).toEqual({
      step: 'photos',
      name: 'Мої ключі',
      count: 2,
      page: 'item',
      path: '/items/i1',
    });
    expect(catalog.listDatasets).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'personal' }),
    );
    catalog.listImages.mockResolvedValue(Array(3).fill({ status: 'Processed' }));
    expect((await find()).step).toBe('finish');
    catalog.listImages.mockRejectedValue(new Error('down'));
    expect((await find()).step).toBe('unknown');
  });

  it('then to loading a configuration onto the device', async () => {
    devices.packages.mockResolvedValue([]);
    expect(await find()).toEqual({ step: 'load', page: 'device', path: '/device?part=load' });
  });

  it('then waits until the device has it', async () => {
    devices.packages.mockResolvedValue([{ ...loaded, status: 'Requested' }]);
    expect(await find()).toEqual({ step: 'waiting', page: 'device', path: '/device' });
    devices.packages.mockResolvedValue([loaded]);
    devices.devices.mockResolvedValue([DEVICE]);
    expect((await find()).step).toBe('waiting');
    // With several devices one may lie unused in a drawer.
    const second = { ...DEVICE, id: 'dev2', installedPackageId: 'p1' };
    devices.devices.mockResolvedValue([DEVICE, second]);
    expect((await find()).step).toBe('done');
  });

  it('tells when the device has not got the last changes or could not take them', async () => {
    devices.configurations.mockResolvedValue([{ ...CONFIGURATION, revision: 3 }]);
    expect(await find()).toEqual({ step: 'behind', page: 'device', path: '/device' });
    devices.packages.mockResolvedValue([{ ...loaded, status: 'Failed' }]);
    expect((await find()).step).toBe('refused');
    devices.packages.mockResolvedValue([loaded]);
    devices.devices.mockResolvedValue([DEVICE]);
    devices.deliveries.mockResolvedValue([
      { deviceId: 'dev1', packageId: 'p1', kind: 'Failed', detail: null, at: '' },
    ]);
    expect((await find()).step).toBe('refused');
  });

  it('puts a failed or outdated device before an unfinished thing', async () => {
    catalog.listDatasets.mockResolvedValue({ items: [{ ...item, status: 'Draft' }] });
    catalog.listImages.mockResolvedValue([]);
    devices.configurations.mockResolvedValue([{ ...CONFIGURATION, revision: 3 }]);
    expect((await find()).step).toBe('behind');
    devices.packages.mockResolvedValue([{ ...loaded, status: 'Failed' }]);
    expect((await find()).step).toBe('refused');
  });

  it('then to the first own thing', async () => {
    catalog.listDatasets.mockResolvedValue({ items: [] });
    expect(await find()).toEqual({ step: 'item', page: 'itemNew', path: '/items/new' });
  });

  it('does not guess about a service that did not answer', async () => {
    devices.packages.mockRejectedValue(new Error('down'));
    expect((await find()).step).toBe('unknown');
    devices.packages.mockResolvedValue([loaded]);
    catalog.listDatasets.mockRejectedValue(new Error('down'));
    expect((await find()).step).toBe('unknown');
    billing.account.mockResolvedValue({ status: 'expired' });
    expect((await find()).step).toBe('expired');
  });

  describe('for a helper', () => {
    const set = (status: string, more = {}) => ({ id: 'd1', name: 'Кухня', status, ...more });
    const having = (...items: unknown[]) => catalog.listDatasets.mockResolvedValue({ items });

    beforeEach(() => auth.mode.set('helper'));

    it('is about datasets and training, not about a device', async () => {
      devices.packages.mockClear();
      having();
      expect(await find()).toEqual({
        step: 'dataset',
        page: 'datasetNew',
        path: '/datasets/new',
      });
      expect(catalog.listDatasets).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'training' }),
      );
      expect(devices.packages).not.toHaveBeenCalled();
    });

    it('names the dataset that was sent back', async () => {
      having(set('Ready'), set('Labeling', { id: 'd2', returned: true }));
      expect(await find()).toEqual({
        step: 'returned',
        name: 'Кухня',
        page: 'dataset',
        path: '/datasets/d2',
      });
    });

    it('trains the first model, then goes on with the unfinished datasets', async () => {
      having(set('Draft'), set('Ready'));
      training.jobs.mockResolvedValue([]);
      expect(await find()).toMatchObject({ step: 'train', path: '/training' });
      training.jobs.mockResolvedValue([{ id: 'j1', datasetId: 'd1', status: 'Running' }]);
      expect(await find()).toMatchObject({ step: 'fill', path: '/datasets/d1' });
      having(set('Ready'), set('Labeling', { id: 'd2' }));
      expect(await find()).toMatchObject({ step: 'label', path: '/datasets/d2' });
      having(set('InReview'));
      expect((await find()).step).toBe('helped');
    });

    it('says that a training has failed and which dataset has no model yet', async () => {
      having(set('Ready'), set('Ready', { id: 'd2', name: 'Дача' }));
      training.jobs.mockResolvedValue([{ id: 'j1', datasetId: 'd1', status: 'Failed' }]);
      expect(await find()).toEqual({
        step: 'retrain',
        name: 'Кухня',
        page: 'training',
        path: '/training',
      });
      training.jobs.mockResolvedValue([{ id: 'j1', datasetId: 'd1', status: 'Succeeded' }]);
      expect(await find()).toEqual({ step: 'train', page: 'training', path: '/training' });
    });

    it('starts with the subscription too, and does not guess', async () => {
      catalog.listDatasets.mockRejectedValue(new Error('down'));
      expect((await find()).step).toBe('unknown');
      billing.account.mockResolvedValue({ status: 'expired' });
      expect((await find()).step).toBe('expired');
    });
  });

  it('sends staff to their work', async () => {
    for (const [mode, path] of [
      ['annotator', '/labeling'],
      ['support', '/support-queue'],
    ] as const) {
      auth.mode.set(mode);
      expect((await find()).path).toBe(path);
    }
    auth.mode.set('admin');
    expect((await find()).step).toBe('quiet');
  });
});
