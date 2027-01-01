import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DevicesApi } from './devices-api';
import {
  CONFIG,
  CONFIGURATION,
  DEVICE,
  PACKAGE,
  PUBLISHED,
  SETTINGS,
} from '../../../testing/devices';

describe('DevicesApi', () => {
  let api: DevicesApi;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(DevicesApi);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('reads and saves the device settings', async () => {
    const read = api.config();
    http.expectOne('/api/devices/config').flush(CONFIG);
    expect(await read).toEqual(CONFIG);

    const changed = { ...SETTINGS, volume: 50 };
    const saved = api.saveConfig(changed, 4);
    const req = http.expectOne('/api/devices/config?replaces=4');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual(changed);
    req.flush({ ...CONFIG, version: 2, settings: changed });
    expect((await saved).version).toBe(2);
  });

  it('lists and revokes devices', async () => {
    const list = api.devices();
    http.expectOne('/api/devices/devices').flush([DEVICE]);
    expect(await list).toEqual([DEVICE]);

    const revoke = api.revoke('dev1');
    const revokeReq = http.expectOne('/api/devices/devices/dev1');
    expect(revokeReq.request.method).toBe('DELETE');
    revokeReq.flush(null, { status: 204, statusText: 'No Content' });
    await revoke;
  });

  it('finds a device in the same network and takes it', async () => {
    const found = api.visibleDevices();
    const device = { id: 'v1', name: 'SensePath', visibleUntil: '2026-12-25T12:03:00Z' };
    http.expectOne('/api/devices/visible-devices').flush([device]);
    expect(await found).toEqual([device]);

    const taken = api.pair('v1');
    const request = http.expectOne('/api/devices/visible-devices/v1/pair');
    expect(request.request.method).toBe('POST');
    request.flush(DEVICE);
    expect(await taken).toEqual(DEVICE);
  });

  it('keeps configurations and loads one onto the device', async () => {
    const list = api.configurations();
    http.expectOne('/api/devices/configurations').flush([CONFIGURATION]);
    expect(await list).toEqual([CONFIGURATION]);

    const body = { name: 'Дім', modelId: 'm1', things: ['keys'], items: [] };
    const created = api.createConfiguration(body);
    const post = http.expectOne('/api/devices/configurations');
    expect([post.request.method, post.request.body]).toEqual(['POST', body]);
    post.flush(CONFIGURATION);
    await created;

    const changed = api.changeConfiguration('c1', body);
    const put = http.expectOne('/api/devices/configurations/c1');
    expect([put.request.method, put.request.body]).toEqual(['PUT', body]);
    put.flush(CONFIGURATION);
    await changed;

    const deleted = api.deleteConfiguration('c1');
    const remove = http.expectOne('/api/devices/configurations/c1');
    expect(remove.request.method).toBe('DELETE');
    remove.flush(null, { status: 204, statusText: 'No Content' });
    await deleted;

    const loaded = api.loadConfiguration('c1');
    const load = http.expectOne('/api/devices/packages');
    expect(load.request.body).toEqual({ configurationId: 'c1' });
    load.flush(PACKAGE);
    expect(await loaded).toEqual(PACKAGE);
  });

  it('lists the ready items of the person', async () => {
    const items = api.personalItems();
    const keys = {
      id: 'i1',
      name: 'Мої ключі',
      classKey: 'keys',
      photos: 3,
      readyAt: '2026-12-10T09:00:00Z',
    };
    http.expectOne('/api/devices/personal-items').flush([keys]);
    expect(await items).toEqual([keys]);
  });

  it('lists published models and downloads a package as a file', async () => {
    const models = api.models();
    http.expectOne('/api/devices/models').flush([PUBLISHED]);
    expect(await models).toEqual([PUBLISHED]);

    const list = api.packages();
    http.expectOne('/api/devices/packages').flush([PACKAGE]);
    expect(await list).toEqual([PACKAGE]);

    const file = api.packageFile('p1');
    const fileReq = http.expectOne('/api/devices/packages/p1/file');
    expect(fileReq.request.responseType).toBe('blob');
    fileReq.flush(new Blob(['zip']));
    expect(await file).toBeInstanceOf(Blob);
  });

  it('reads the delivery log', async () => {
    const log = api.deliveries();
    http.expectOne('/api/devices/deliveries').flush([]);
    expect(await log).toEqual([]);
  });
});
