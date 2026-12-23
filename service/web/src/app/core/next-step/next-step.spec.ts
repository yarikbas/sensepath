import { TestBed } from '@angular/core/testing';
import { fakeAuth } from '../../../testing/auth';
import { AuthService } from '../auth/auth.service';
import { BillingApi } from '../billing/billing-api';
import { CatalogApi } from '../catalog/catalog-api';
import { DevicesApi } from '../devices/devices-api';
import { DEVICE, PACKAGE, PUBLISHED } from '../../../testing/devices';
import { NextStep } from './next-step';

describe('NextStep', () => {
  const auth = fakeAuth('user', 'helper', 'annotator', 'support', 'admin');
  const item = { id: 'k', name: 'Мої ключі', kind: 'personal', status: 'Ready' };
  const billing = { account: vi.fn() };
  const devices = { packages: vi.fn(), models: vi.fn(), devices: vi.fn() };
  const catalog = { listDatasets: vi.fn(), listImages: vi.fn() };

  /** Everything is done; each test takes something away. */
  beforeEach(() => {
    auth.isAuthenticated.set(true);
    auth.mode.set('user');
    billing.account.mockResolvedValue({ status: 'trial' });
    devices.packages.mockResolvedValue([PACKAGE]);
    devices.models.mockResolvedValue([PUBLISHED]);
    devices.devices.mockResolvedValue([{ ...DEVICE, installedPackageId: 'p1' }]);
    catalog.listDatasets.mockResolvedValue({ items: [item] });
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: BillingApi, useValue: billing },
        { provide: DevicesApi, useValue: devices },
        { provide: CatalogApi, useValue: catalog },
      ],
    });
  });

  const find = () => TestBed.inject(NextStep).find();

  it('sends a guest to registration without asking the services', async () => {
    auth.isAuthenticated.set(false);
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
    expect(await find()).toEqual({ step: 'expired', page: 'billing', path: '/billing' });
  });

  it('names the dataset that was sent back', async () => {
    auth.mode.set('helper');
    const back = { id: 'd1', name: 'Кухня', status: 'Labeling', returned: true };
    catalog.listDatasets.mockResolvedValue({ items: [item, back] });
    expect(await find()).toEqual({
      step: 'returned',
      name: 'Кухня',
      page: 'dataset',
      path: '/datasets/d1',
    });
  });

  it('leads to the first package', async () => {
    devices.packages.mockResolvedValue([{ ...PACKAGE, status: 'Failed' }]);
    expect(await find()).toMatchObject({ step: 'package', path: '/device/community' });
    devices.packages.mockResolvedValue([{ ...PACKAGE, status: 'Requested' }]);
    expect((await find()).step).toBe('building');
    devices.packages.mockResolvedValue([]);
    devices.models.mockResolvedValue([]);
    expect(await find()).toMatchObject({ step: 'model', path: '/settings/mode' });
  });

  it('then to a device that has it', async () => {
    devices.devices.mockResolvedValue([{ ...DEVICE, revoked: true, installedPackageId: 'p1' }]);
    expect((await find()).step).toBe('device');
    devices.devices.mockResolvedValue([DEVICE]);
    expect((await find()).step).toBe('install');
  });

  it('then to the own things of the person', async () => {
    catalog.listDatasets.mockResolvedValue({ items: [{ ...item, kind: 'training' }] });
    expect(await find()).toMatchObject({ step: 'item', page: 'itemNew', path: '/datasets/new' });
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

  it('does not guess about a service that did not answer', async () => {
    devices.packages.mockRejectedValue(new Error('down'));
    expect((await find()).step).toBe('unknown');
    billing.account.mockResolvedValue({ status: 'expired' });
    expect((await find()).step).toBe('expired');
  });

  it('leads a helper from photos to training', async () => {
    auth.mode.set('helper');
    expect(await find()).toMatchObject({ step: 'data', path: '/datasets/starter' });
    catalog.listDatasets.mockResolvedValue({ items: [{ kind: 'training', status: 'Labeling' }] });
    expect(await find()).toMatchObject({ step: 'continue', path: '/datasets' });
    catalog.listDatasets.mockResolvedValue({ items: [{ kind: 'training', status: 'Ready' }] });
    expect(await find()).toMatchObject({ step: 'train', path: '/training' });
  });

  it.each([
    ['annotator', 'labeling', '/labeling'],
    ['support', 'supportQueue', '/support-queue'],
    ['admin', 'reviewQueue', '/review'],
  ] as const)('sends a person in the mode %s to their queue', async (mode, page, path) => {
    auth.mode.set(mode);
    expect(await find()).toEqual({ step: 'queue', page, path });
  });
});
