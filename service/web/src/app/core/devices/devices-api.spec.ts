import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { DevicesApi } from './devices-api';
import { CONFIG, DEVICE, PACKAGE, PUBLISHED, SETTINGS } from '../../../testing/devices';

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
    const saved = api.saveConfig(changed);
    const req = http.expectOne('/api/devices/config');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual(changed);
    req.flush({ ...CONFIG, version: 2, settings: changed });
    expect((await saved).version).toBe(2);
  });

  it('asks for a pairing code and lists and revokes devices', async () => {
    const code = api.pairingCode();
    const codeReq = http.expectOne('/api/devices/pairing-codes');
    expect(codeReq.request.method).toBe('POST');
    codeReq.flush({ code: '123456', expiresAt: '2026-12-10T10:10:00Z' });
    expect((await code).code).toBe('123456');

    const list = api.devices();
    http.expectOne('/api/devices/devices').flush([DEVICE]);
    expect(await list).toEqual([DEVICE]);

    const revoke = api.revoke('dev1');
    const revokeReq = http.expectOne('/api/devices/devices/dev1');
    expect(revokeReq.request.method).toBe('DELETE');
    revokeReq.flush(null, { status: 204, statusText: 'No Content' });
    await revoke;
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

  it('lists published models, requests a package and downloads it as a file', async () => {
    const models = api.models();
    http.expectOne('/api/devices/models').flush([PUBLISHED]);
    expect(await models).toEqual([PUBLISHED]);

    const requested = api.requestPackage('m1');
    const req = http.expectOne('/api/devices/packages');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ modelId: 'm1' });
    req.flush({ ...PACKAGE, status: 'Requested' });
    expect((await requested).status).toBe('Requested');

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
