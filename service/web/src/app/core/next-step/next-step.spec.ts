import { TestBed } from '@angular/core/testing';
import { DEVICE, PACKAGE } from '../../../testing/devices';
import { fakeAuth } from '../../../testing/auth';
import { AuthService } from '../auth/auth.service';
import { CatalogApi } from '../catalog/catalog-api';
import { DevicesApi } from '../devices/devices-api';
import { NextStep } from './next-step';

describe('NextStep', () => {
  const devices = { devices: vi.fn(), packages: vi.fn() };
  const catalog = { listDatasets: vi.fn(), listImages: vi.fn() };
  const thing = { id: 'd1', name: 'Мої ключі', kind: 'personal', status: 'Draft' };

  let auth: ReturnType<typeof fakeAuth>;

  function find() {
    return TestBed.inject(NextStep).find();
  }

  beforeEach(() => {
    auth = fakeAuth('user', 'helper');
    devices.devices.mockReset().mockResolvedValue([DEVICE]);
    devices.packages.mockReset().mockResolvedValue([{ ...PACKAGE, status: 'Ready' }]);
    catalog.listDatasets.mockReset().mockResolvedValue({ items: [] });
    catalog.listImages.mockReset().mockResolvedValue([]);
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: DevicesApi, useValue: devices },
        { provide: CatalogApi, useValue: catalog },
      ],
    });
  });

  it('starts with the device, then the package', async () => {
    devices.devices.mockResolvedValue([{ ...DEVICE, revoked: true }]);
    devices.packages.mockResolvedValue([]);
    expect(await find()).toEqual({ key: 'pair', link: ['/devices'] });

    devices.devices.mockResolvedValue([DEVICE]);
    expect(await find()).toEqual({ key: 'package', link: ['/packages'] });
  });

  it('then leads to a thing that is not finished', async () => {
    catalog.listDatasets.mockResolvedValue({
      items: [{ ...thing, id: 'd0', kind: 'training' }, thing],
    });
    catalog.listImages.mockResolvedValue([{ status: 'Processed' }, { status: 'Rejected' }]);
    expect(await find()).toEqual({
      key: 'photos',
      link: ['/datasets', 'd1'],
      params: { name: 'Мої ключі', count: 2 },
    });

    catalog.listImages.mockResolvedValue(Array(3).fill({ status: 'Processed' }));
    expect(await find()).toEqual({
      key: 'finish',
      link: ['/datasets', 'd1'],
      params: { name: 'Мої ключі', count: 0 },
    });
  });

  it('suggests nothing when all is done or a service does not answer', async () => {
    expect(await find()).toBeNull();
    devices.devices.mockRejectedValue(new Error('403'));
    expect(await find()).toBeNull();
  });

  it('suggests nothing in a mode where its pages are closed', async () => {
    devices.devices.mockResolvedValue([]);
    auth.mode.set('helper');
    expect(await find()).toBeNull();
    expect(devices.devices).not.toHaveBeenCalled();
  });
});
