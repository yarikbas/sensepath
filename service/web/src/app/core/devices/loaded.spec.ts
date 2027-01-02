import { TestBed } from '@angular/core/testing';
import { CONFIG, CONFIGURATION, DEVICE, PACKAGE } from '../../../testing/devices';
import { DevicesApi } from './devices-api';
import { DevicePackage } from './devices.models';
import { DevicesKnowledge, MyDevices, loadedDevices } from './loaded';

const loaded: DevicePackage = {
  ...PACKAGE,
  configurationId: 'c1',
  configurationName: 'Стара назва',
  configurationRevision: 2,
  personalItems: [{ id: 'i1', readyAt: '2026-12-10T09:00:00Z' }],
};
const keys = {
  id: 'i1',
  name: 'Мої ключі',
  classKey: 'keys',
  photos: 6,
  readyAt: '2026-12-10T09:00:00Z',
};
const known: DevicesKnowledge = {
  devices: [{ ...DEVICE, installedPackageId: 'p1' }],
  packages: [loaded],
  deliveries: [],
  configurations: [CONFIGURATION],
  configVersion: 1,
  ready: [keys],
};
const stateWith = (change: Partial<DevicesKnowledge>) =>
  loadedDevices({ ...known, ...change })[0].state;

describe('loadedDevices', () => {
  it('names the configuration as it is called now and leaves out disconnected devices', () => {
    const gone = { ...DEVICE, id: 'dev2', revoked: true };
    const [only, ...others] = loadedDevices({ ...known, devices: [...known.devices, gone] });
    expect(only).toMatchObject({ state: 'working', configuration: 'Дім' });
    expect(others).toEqual([]);
    expect(loadedDevices({ ...known, configurations: [] })[0].configuration).toBe('Стара назва');
  });

  it('follows a configuration on its way to the device', () => {
    expect(stateWith({ packages: [] })).toBe('empty');
    // The files of a removed package are gone from the site, but the device goes on with what it has.
    expect(stateWith({ packages: [{ ...loaded, status: 'Removed' }] })).toBe('behind');
    const bare = { devices: [DEVICE], packages: [{ ...loaded, status: 'Removed' as const }] };
    expect(stateWith(bare)).toBe('empty');
    const next = { ...loaded, id: 'p2', requestedAt: '2026-12-11T10:00:00Z' };
    expect(stateWith({ packages: [loaded, { ...next, status: 'Requested' }] })).toBe('preparing');
    expect(stateWith({ packages: [loaded, { ...next, status: 'Failed' }] })).toBe('failed');
    expect(stateWith({ packages: [loaded, next] })).toBe('waiting');
    const refusal = {
      deviceId: 'dev1',
      packageId: 'p2',
      kind: 'Failed' as const,
      detail: null,
      at: '2026-12-11T10:05:00Z',
    };
    expect(stateWith({ packages: [loaded, next], deliveries: [refusal] })).toBe('refused');
  });

  it('tells when the site has something newer', () => {
    expect(stateWith({ configurations: [{ ...CONFIGURATION, revision: 3 }] })).toBe('behind');
    expect(stateWith({ configVersion: 2 })).toBe('behind');
    expect(stateWith({ ready: [{ ...keys, readyAt: '2026-12-20T09:00:00Z' }] })).toBe('behind');
    // A thing that is not in the configuration changes nothing.
    expect(stateWith({ ready: [keys, { ...keys, id: 'i2' }] })).toBe('working');
  });
});

describe('MyDevices', () => {
  it('works without what only adds details', async () => {
    const api = {
      devices: async () => [DEVICE],
      packages: async () => [loaded],
      configurations: async () => [CONFIGURATION],
      config: async () => CONFIG,
      deliveries: () => Promise.reject(new Error('down')),
      personalItems: () => Promise.reject(new Error('down')),
    };
    TestBed.configureTestingModule({ providers: [{ provide: DevicesApi, useValue: api }] });
    expect(await TestBed.inject(MyDevices).load()).toEqual({
      devices: [DEVICE],
      packages: [loaded],
      configurations: [CONFIGURATION],
      configVersion: 1,
      deliveries: [],
      ready: [],
    });
  });
});
