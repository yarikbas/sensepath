import { TestBed } from '@angular/core/testing';
import { fakeAuth } from '../../../testing/auth';
import { AuthService } from '../auth/auth.service';
import { BillingApi } from '../billing/billing-api';
import { CatalogApi } from '../catalog/catalog-api';
import { DevicesApi } from '../devices/devices-api';
import { TrainingApi } from '../training/training-api';
import { CONFIG, DEVICE, PACKAGE, PUBLISHED } from '../../../testing/devices';
import { NextStep } from './next-step';

describe('NextStep', () => {
  let auth: ReturnType<typeof fakeAuth>;
  const training = { jobs: vi.fn(), waitingModels: vi.fn() };
  const item = { id: 'k', name: 'Мої ключі', kind: 'personal', status: 'Ready' };
  const billing = { account: vi.fn() };
  const devices = {
    packages: vi.fn(),
    models: vi.fn(),
    devices: vi.fn(),
    config: vi.fn(),
    personalItems: vi.fn(),
    deliveries: vi.fn(),
  };
  const ready = {
    id: 'k',
    name: 'Мої ключі',
    classKey: 'uah-100',
    photos: 3,
    readyAt: '2026-12-10T09:00:00Z',
  };
  const catalog = { listDatasets: vi.fn(), listImages: vi.fn(), reviewQueue: vi.fn() };

  /** Everything is done; each test takes something away. */
  beforeEach(() => {
    auth = fakeAuth('user', 'helper');
    training.jobs.mockResolvedValue([{ id: 'j1' }]);
    billing.account.mockResolvedValue({ status: 'trial' });
    devices.packages.mockResolvedValue([PACKAGE]);
    devices.models.mockResolvedValue([PUBLISHED]);
    devices.devices.mockResolvedValue([{ ...DEVICE, installedPackageId: 'p1' }]);
    devices.config.mockResolvedValue(CONFIG);
    devices.personalItems.mockResolvedValue([ready]);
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
    devices.packages.mockResolvedValue([]);
    expect(await find()).toEqual({ step: 'expired', page: 'billing', path: '/billing?part=pay' });
  });

  it('leads to the first package', async () => {
    devices.packages.mockResolvedValue([{ ...PACKAGE, status: 'Failed' }]);
    expect(await find()).toMatchObject({ step: 'package', path: '/device/community' });
    devices.packages.mockResolvedValue([{ ...PACKAGE, status: 'Requested' }]);
    expect((await find()).step).toBe('building');
    devices.packages.mockResolvedValue([]);
    devices.models.mockResolvedValue([]);
    expect(await find()).toMatchObject({ step: 'model', path: '/support' });
  });

  it('then to a device that has it', async () => {
    devices.devices.mockResolvedValue([{ ...DEVICE, revoked: true, installedPackageId: 'p1' }]);
    expect((await find()).step).toBe('device');
    devices.devices.mockResolvedValue([DEVICE]);
    expect((await find()).step).toBe('install');
  });

  it('then to the own things of the person', async () => {
    catalog.listDatasets.mockResolvedValue({ items: [] });
    expect(await find()).toEqual({ step: 'item', page: 'itemNew', path: '/datasets/new' });
    expect(catalog.listDatasets).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'personal' }),
    );
  });

  it('then to the item that is not finished, counting the photos it still needs', async () => {
    catalog.listDatasets.mockResolvedValue({ items: [{ ...item, status: 'Draft' }] });
    catalog.listImages.mockResolvedValue([{ status: 'Processed' }, { status: 'Rejected' }]);
    expect(await find()).toEqual({
      step: 'photos',
      name: 'Мої ключі',
      count: 2,
      page: 'item',
      path: '/datasets/k',
    });
    catalog.listImages.mockResolvedValue(Array(3).fill({ status: 'Processed' }));
    expect((await find()).step).toBe('finish');
    catalog.listImages.mockRejectedValue(new Error('down'));
    expect((await find()).step).toBe('unknown');
  });

  it('then to a new package when the device has not got the last changes', async () => {
    const update = { step: 'update', page: 'items', path: '/device/model/items?part=update' };
    devices.personalItems.mockResolvedValue([ready, { ...ready, id: 'new' }]);
    expect(await find()).toEqual(update);
    devices.personalItems.mockResolvedValue([ready]);
    devices.config.mockResolvedValue({ ...CONFIG, version: 2 });
    expect(await find()).toEqual(update);
  });

  it('then to a newer ready-made model', async () => {
    const old = { ...PUBLISHED, starter: true };
    const newer = { ...old, id: 'm2', publishedAt: '2026-12-20T08:00:00Z' };
    devices.models.mockResolvedValue([newer, old]);
    expect(await find()).toEqual({
      step: 'newer',
      page: 'community',
      path: '/device/community',
    });
  });

  it('then waits until a device has the newest package', async () => {
    const next = { ...PACKAGE, id: 'p2', requestedAt: '2026-12-11T10:00:00Z' };
    devices.packages.mockResolvedValue([{ ...next, status: 'Requested' }, PACKAGE]);
    expect((await find()).step).toBe('building');
    devices.packages.mockResolvedValue([next, PACKAGE]);
    expect((await find()).step).toBe('install');
    const second = { ...DEVICE, id: 'dev2', installedPackageId: 'p2' };
    devices.devices.mockResolvedValue([{ ...DEVICE, installedPackageId: 'p1' }, second]);
    expect((await find()).step).toBe('done');
  });

  it('says that the device went back to the package before', async () => {
    const next = { ...PACKAGE, id: 'p2', requestedAt: '2026-12-11T10:00:00Z' };
    devices.packages.mockResolvedValue([next, PACKAGE]);
    devices.deliveries.mockResolvedValue([
      { deviceId: 'dev1', packageId: 'p2', kind: 'Failed', detail: null, at: '' },
    ]);
    expect(await find()).toEqual({
      step: 'refused',
      page: 'items',
      path: '/device/model/items?part=update',
    });

    // One device that works with the newest package is enough here, too.
    const second = { ...DEVICE, id: 'dev2', installedPackageId: 'p2' };
    devices.devices.mockResolvedValue([{ ...DEVICE, installedPackageId: 'p1' }, second]);
    expect((await find()).step).toBe('done');
    // A device that never had a package does not count as one that has the newest.
    const empty = { ...DEVICE, id: 'dev3', installedPackageId: null };
    devices.devices.mockResolvedValue([{ ...DEVICE, installedPackageId: 'p1' }, empty]);
    devices.deliveries.mockResolvedValue([]);
    expect((await find()).step).toBe('install');
  });

  it('does not say that everything is done when it could not compare', async () => {
    devices.personalItems.mockRejectedValue(new Error('down'));
    expect((await find()).step).toBe('unknown');
  });

  it('does not guess about a service that did not answer', async () => {
    devices.packages.mockRejectedValue(new Error('down'));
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
        page: 'starter',
        path: '/datasets/starter',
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
      training.jobs.mockResolvedValue([{ id: 'j1' }]);
      expect(await find()).toMatchObject({ step: 'fill', path: '/datasets/d1' });
      having(set('Draft'), set('Labeling', { id: 'd2' }));
      expect(await find()).toMatchObject({ step: 'label', path: '/datasets/d2' });
      having(set('InReview'));
      expect((await find()).step).toBe('helped');
    });

    it('starts with the subscription too, and does not guess', async () => {
      catalog.listDatasets.mockRejectedValue(new Error('down'));
      expect((await find()).step).toBe('unknown');
      billing.account.mockResolvedValue({ status: 'expired' });
      expect((await find()).step).toBe('expired');
    });
  });

  describe('for an admin', () => {
    beforeEach(() => {
      auth.mode.set('admin');
      catalog.reviewQueue.mockResolvedValue([]);
      training.waitingModels.mockResolvedValue(0);
    });

    it('is the review first, because people wait for it', async () => {
      catalog.reviewQueue.mockResolvedValue([{ id: 'd1' }, { id: 'd2' }]);
      training.waitingModels.mockResolvedValue(1);
      expect(await find()).toEqual({
        step: 'check',
        count: 2,
        page: 'reviewQueue',
        path: '/review',
      });
    });

    it('then the models that no device can get before they are published', async () => {
      training.waitingModels.mockResolvedValue(3);
      expect(await find()).toEqual({ step: 'publish', count: 3, page: 'models', path: '/models' });
    });

    it('says when nobody waits, and does not guess', async () => {
      expect(await find()).toEqual({ step: 'quiet', page: null, path: null });
      training.waitingModels.mockRejectedValue(new Error('down'));
      expect((await find()).step).toBe('unknown');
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
  });
});
