import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter, ActivatedRoute, convertToParamMap } from '@angular/router';
import { CONFIG, CONFIGURATION, DEVICE, PACKAGE } from '../../../testing/devices';
import { translocoTesting } from '../../../testing/i18n';
import { openPart } from '../../../testing/steps';
import { fakeCatalog } from '../../../testing/things';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { DevicesApi } from '../../core/devices/devices-api';
import { Configuration, Device, DevicePackage } from '../../core/devices/devices.models';
import { Confirm } from '../../core/ui/confirm';
import { SAVE_FILE } from '../../core/ui/save-file';
import { DEVICE_POLL_MS, DevicePage } from './device.page';

const loaded: DevicePackage = {
  ...PACKAGE,
  configurationId: 'c1',
  configurationName: 'Дім',
  configurationRevision: 2,
};
const seen = { id: 'v1', name: 'SensePath', visibleUntil: '2026-12-25T12:03:00Z' };

describe('DevicePage', () => {
  let devices: Device[];
  let packages: DevicePackage[];
  let configurations: Configuration[];
  const api = {
    devices: async () => devices,
    packages: async () => packages,
    configurations: async () => configurations,
    config: async () => CONFIG,
    deliveries: async () => [],
    personalItems: async () => [],
    visibleDevices: vi.fn(),
    pair: vi.fn(),
    revoke: vi.fn(async () => {
      devices = [];
    }),
    loadConfiguration: vi.fn(async () => {
      packages = [
        { ...loaded, id: 'p2', status: 'Requested', requestedAt: '2026-12-25T10:00:00Z' },
        ...packages,
      ];
      return packages[0];
    }),
    packageFile: async () => new Blob(['zip']),
  };
  const confirm = { ask: vi.fn(async () => true) };
  const saveFile = vi.fn();
  let fixture: ComponentFixture<DevicePage>;
  let el: HTMLElement;

  beforeEach(() => {
    devices = [{ ...DEVICE, installedPackageId: 'p1' }];
    packages = [loaded];
    configurations = [CONFIGURATION];
    api.visibleDevices.mockReset().mockResolvedValue([]);
    api.pair.mockReset();
    [api.loadConfiguration, api.revoke, saveFile].forEach((f) => f.mockClear());
  });

  async function settle(ms = 0) {
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, ms));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function setup(configuration?: string) {
    TestBed.configureTestingModule({
      imports: [DevicePage, translocoTesting()],
      providers: [
        provideRouter([]),
        ...(configuration
          ? [
              {
                provide: ActivatedRoute,
                useValue: {
                  snapshot: { queryParamMap: convertToParamMap({ configuration }) },
                },
              },
            ]
          : []),
        { provide: DevicesApi, useValue: api },
        { provide: CatalogApi, useValue: fakeCatalog() },
        { provide: Confirm, useValue: confirm },
        { provide: SAVE_FILE, useValue: saveFile },
        { provide: DEVICE_POLL_MS, useValue: 5 },
      ],
    });
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(DevicePage);
    el = fixture.nativeElement as HTMLElement;
    await settle();
  }

  const states = () => el.querySelector('.states')!.textContent.trim();
  const list = () => [...el.querySelectorAll('app-parts > .choices a')].map((a) => a.textContent);

  async function press(selector: string) {
    el.querySelector<HTMLElement>(selector)!.click();
    await settle();
  }

  it('says what works on the device and offers what can be done with it', async () => {
    await setup();
    expect(states()).toBe('Окуляри: працює конфігурація «Дім».');
    expect(list()).toEqual([
      'Завантажити конфігурацію',
      'Голос і керування',
      'Під’єднати пристрій',
      'Від’єднати пристрій',
    ]);
    expect(el.querySelector('.again')).toBeNull();
  });

  it('says before and after loading what the device cannot look for yet', async () => {
    configurations = [{ ...CONFIGURATION, unknown: ['vinyk', 'umbrella'] }];
    await setup();
    const unknown = 'Пристрій ще не вміє шукати: Віник, Парасоля.';
    expect(el.querySelector('.configurations p')!.textContent).toContain(unknown);
    await press('.configurations button');
    expect(el.querySelector('.done')!.textContent).toBe(unknown);
  });

  it('starts with connecting when there is no device', async () => {
    devices = [];
    await setup();
    expect(states()).toBe('Пристрій ще не під’єднано.');
    expect(list()[0]).toBe('Під’єднати пристрій');
  });

  it('finds the device by itself and takes it with one press', async () => {
    devices = [];
    packages = [];
    await setup();
    expect(api.visibleDevices).not.toHaveBeenCalled();
    await openPart(fixture, 'connect');
    expect(el.querySelector('.search')!.textContent).toContain('Шукаю пристрій');
    api.visibleDevices.mockResolvedValue([seen]);
    await settle(20);
    expect(el.querySelector('.search')!.textContent).toContain('Його ім’я: SensePath');

    api.pair.mockImplementation(async () => {
      devices = [{ ...DEVICE, name: 'SensePath' }];
      return devices[0];
    });
    await press('.found button');
    expect(api.pair).toHaveBeenCalledWith('v1');
    expect(el.querySelector('.done')!.textContent).toBe('SensePath під’єднано.');
    // It is silent without a configuration, so the next step is open already.
    expect(el.querySelector('#part-load')!.hasAttribute('hidden')).toBe(false);
  });

  it('does not ask to load what is on its way already when it came from a configuration', async () => {
    devices = [];
    packages = [{ ...packages[0], configurationId: 'c1' }];
    await setup('c1');
    await openPart(fixture, 'connect');
    api.visibleDevices.mockResolvedValue([seen]);
    await settle(20);
    api.pair.mockImplementation(async () => {
      devices = [{ ...DEVICE, name: 'SensePath' }];
      return devices[0];
    });
    await press('.found button');

    expect(el.querySelector('#part-load')!.hasAttribute('hidden')).toBe(true);
  });

  it('says that there is no connection instead of blaming the device', async () => {
    devices = [];
    await setup();
    api.visibleDevices.mockRejectedValue(new HttpErrorResponse({ status: 0 }));
    await openPart(fixture, 'connect');
    await settle(100);
    expect(el.querySelector('.search')!.textContent).toContain('Немає зв’язку');
    api.visibleDevices.mockResolvedValue([seen]);
    await settle(20);
    expect(el.querySelector('.search')!.textContent).toContain('SensePath');
  });

  it('tells what to check when nothing is found for long, and lets choose one of several', async () => {
    devices = [];
    await setup();
    await openPart(fixture, 'connect');
    await vi.waitFor(async () => {
      await settle(20);
      expect(el.querySelector('.search')!.textContent).toContain('Пристрою поки не видно');
    });
    api.visibleDevices.mockResolvedValue([seen, { ...seen, id: 'v2', name: 'SensePath 2' }]);
    await settle(20);
    expect(el.querySelector('.search')!.textContent).toContain('Поруч кілька пристроїв');
    expect(el.querySelectorAll('.found button')).toHaveLength(2);
  });

  it('loads a configuration and follows it to the device', async () => {
    await setup();
    await press('.configurations button');
    expect(api.loadConfiguration).toHaveBeenCalledWith('c1');
    expect(states()).toContain('готую конфігурацію «Дім»');
    packages = [{ ...packages[0], status: 'Ready' }, loaded];
    await settle(20);
    expect(states()).toContain('Пристрій візьме її сам');
    devices = [{ ...DEVICE, installedPackageId: 'p2' }];
    await settle(20);
    expect(states()).toBe('Окуляри: працює конфігурація «Дім».');
  });

  it('loads the changed configuration again with one press', async () => {
    configurations = [{ ...CONFIGURATION, revision: 3 }];
    await setup();
    expect(states()).toContain('без останніх змін');
    await press('.again');
    expect(api.loadConfiguration).toHaveBeenCalledWith('c1');
  });

  it('explains why a configuration cannot be loaded', async () => {
    await setup();
    api.loadConfiguration.mockRejectedValueOnce(
      new HttpErrorResponse({ status: 409, error: { code: 'NothingKnown' } }),
    );
    await press('.configurations button');
    expect(el.querySelector('[role=alert]')!.textContent).toContain(
      'ще не вміє шукати жодної речі',
    );
  });

  it('gives the file for a device without the internet', async () => {
    await setup();
    await press('.file');
    expect(saveFile).toHaveBeenCalledWith(expect.any(Blob), 'sensepath-dim.zip');
  });

  it('disconnects the device after a question', async () => {
    await setup();
    await press('.disconnect');
    expect(confirm.ask).toHaveBeenCalled();
    expect(api.revoke).toHaveBeenCalledWith('dev1');
    expect(el.querySelector('.done')!.textContent).toBe('Окуляри від’єднано.');
    expect(states()).toBe('Пристрій ще не під’єднано.');
  });
});
