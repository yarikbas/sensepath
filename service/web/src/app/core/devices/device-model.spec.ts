import { TestBed } from '@angular/core/testing';
import { CONFIG, PACKAGE, PUBLISHED, SETTINGS } from '../../../testing/devices';
import { translocoTesting } from '../../../testing/i18n';
import { ClassNameList, ClassNames } from '../catalog/class-names';
import { DeviceModel } from './device-model';
import { DevicesApi } from './devices-api';
import { DeviceSettings, PublishedModel } from './devices.models';

const HOME: PublishedModel = {
  ...PUBLISHED,
  id: 'home',
  name: 'keys, mug',
  labels: ['keys', 'mug', 'bottle'],
  starter: true,
};
const NAMES = new ClassNameList(
  new Map([
    ['keys', 'Ключі'],
    ['mug', 'Чашка'],
    ['bottle', 'Пляшка'],
    ['uah-100', '100 гривень'],
  ]),
);

describe('DeviceModel', () => {
  let settings: DeviceSettings;
  const api = {
    models: vi.fn(),
    packages: vi.fn(),
    config: vi.fn(async () => ({ ...CONFIG, settings })),
    saveConfig: vi.fn(async (s: DeviceSettings) => ({ ...CONFIG, settings: s })),
    requestPackage: vi.fn(async (modelId: string) => ({ ...PACKAGE, modelId })),
  };
  let device: DeviceModel;

  beforeEach(() => {
    settings = SETTINGS;
    Object.values(api).forEach((f) => f.mockClear());
    api.models.mockResolvedValue([PUBLISHED, HOME]);
    api.packages.mockResolvedValue([]);
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        { provide: DevicesApi, useValue: api },
        { provide: ClassNames, useValue: { load: async () => NAMES } },
      ],
    });
    device = TestBed.inject(DeviceModel);
  });

  it('starts with the ready-made model, and all its items are on', async () => {
    const chosen = await device.load();
    expect(chosen.model?.id).toBe('home');
    expect(chosen.active.map((k) => chosen.names.of(k))).toEqual(['Ключі', 'Пляшка', 'Чашка']);
    expect(chosen.silent).toEqual([]);
  });

  it('takes the model of the newest package that is still published', async () => {
    api.packages.mockResolvedValue([
      { ...PACKAGE, id: 'old', modelId: 'home', requestedAt: '2026-12-01T10:00:00Z' },
      { ...PACKAGE, id: 'new', modelId: 'm1', requestedAt: '2026-12-02T10:00:00Z' },
      { ...PACKAGE, id: 'gone', modelId: 'gone', requestedAt: '2026-12-03T10:00:00Z' },
      {
        ...PACKAGE,
        id: 'bad',
        modelId: 'home',
        status: 'Failed',
        requestedAt: '2026-12-04T10:00:00Z',
      },
    ]);
    expect((await device.load()).model?.id).toBe('m1');
  });

  it('tells the items of the model that the person has turned off', async () => {
    settings = { ...SETTINGS, activeClasses: ['mug', 'uah-100'] };
    const chosen = await device.load();
    expect(chosen.active).toEqual(['mug']);
    expect(chosen.silent).toEqual(['keys', 'bottle']);
  });

  it('saves the items and keeps the other settings as they are on the server now', async () => {
    const chosen = await device.load();
    settings = { ...SETTINGS, volume: 30 };
    const after = await device.callOut(chosen, ['keys', 'mug']);
    expect(api.saveConfig).toHaveBeenCalledWith({
      ...SETTINGS,
      volume: 30,
      activeClasses: ['keys', 'mug'],
    });
    expect(after.active).toEqual(['keys', 'mug']);
    expect(after.silent).toEqual(['bottle']);

    await device.callOut(after, ['bottle', 'keys', 'mug']);
    expect(api.saveConfig).toHaveBeenLastCalledWith(expect.objectContaining({ activeClasses: [] }));
  });

  it('turns on everything that another model knows, and keeps the choice for the same one', async () => {
    settings = { ...SETTINGS, activeClasses: ['mug'] };
    const chosen = await device.load();
    await device.install(chosen, HOME);
    expect(api.saveConfig).not.toHaveBeenCalled();
    expect(api.requestPackage).toHaveBeenLastCalledWith('home');

    await device.install(chosen, PUBLISHED);
    expect(api.saveConfig).toHaveBeenCalledWith(expect.objectContaining({ activeClasses: [] }));
    expect(api.requestPackage).toHaveBeenLastCalledWith('m1');
  });

  it('names a model by what it knows, and the ready-made one by itself', () => {
    expect(device.title(HOME, NAMES)).toBe('Готова модель SensePath, версія 3');
    expect(device.title({ ...HOME, starter: false }, NAMES)).toBe('Ключі, Чашка, версія 3');

    const chosen = { models: [HOME], names: NAMES };
    const ofHome = { ...PACKAGE, modelId: 'home', modelName: HOME.name };
    expect(device.nameOf(ofHome, chosen)).toBe('Готова модель SensePath');
    expect(device.nameOf({ ...ofHome, modelId: 'gone' }, chosen)).toBe('Ключі, Чашка');
  });

  it('has nothing to say without models', async () => {
    api.models.mockResolvedValue([]);
    expect(await device.load()).toMatchObject({ model: null, active: [], silent: [] });
  });
});
