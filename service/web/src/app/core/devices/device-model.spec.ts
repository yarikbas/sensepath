import { TestBed } from '@angular/core/testing';
import { CONFIG, DEVICE, PACKAGE, PUBLISHED, SETTINGS } from '../../../testing/devices';
import { translocoTesting } from '../../../testing/i18n';
import { ClassNameList, ClassNames } from '../catalog/class-names';
import { DeviceModel } from './device-model';
import { DevicesApi } from './devices-api';
import { Delivery, DeviceSettings, PublishedModel } from './devices.models';

const HOME: PublishedModel = {
  ...PUBLISHED,
  id: 'home',
  name: 'keys, mug',
  title: '',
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
    devices: vi.fn(),
    deliveries: vi.fn(async (): Promise<Delivery[]> => []),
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
    api.devices.mockResolvedValue([DEVICE]);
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

  it('starts with the newest ready-made model', async () => {
    const old = { ...HOME, id: 'old', publishedAt: '2026-11-01T10:00:00Z' };
    api.models.mockResolvedValue([old, HOME]);
    expect((await device.load()).model?.id).toBe('home');
  });

  it('does not take a package for an installed model', async () => {
    const ofHome = { ...PACKAGE, modelId: 'home' };
    expect((await device.load()).state).toBe('new');
    api.packages.mockResolvedValue([{ ...ofHome, status: 'Failed' }]);
    expect((await device.load()).state).toBe('new');
    api.packages.mockResolvedValue([{ ...ofHome, status: 'Requested' }]);
    expect((await device.load()).state).toBe('building');
    // The same when a file was put on the device by hand: it tells about that only when it is online.
    api.packages.mockResolvedValue([ofHome]);
    expect((await device.load()).state).toBe('ready');
    api.packages.mockResolvedValue([{ ...ofHome, status: 'Removed' }]);
    expect((await device.load()).state).toBe('removed');
  });

  it('believes the device that it has installed the model', async () => {
    const newer = { ...PACKAGE, id: 'p2', requestedAt: '2026-12-11T10:00:00Z' };
    api.devices.mockResolvedValue([{ ...DEVICE, installedPackageId: 'p1' }]);
    for (const packages of [
      [PACKAGE],
      // The device keeps working when the file of the package is gone or a new one is being built.
      [{ ...PACKAGE, status: 'Removed' }],
      [{ ...newer, status: 'Requested' }, PACKAGE],
    ]) {
      api.packages.mockResolvedValue(packages);
      const chosen = await device.load();
      expect(chosen.state).toBe('installed');
      expect(chosen.elsewhere).toEqual([]);
    }
    api.devices.mockResolvedValue([{ ...DEVICE, installedPackageId: 'p1', revoked: true }]);
    expect((await device.load()).state).toBe('building');
  });

  it('knows which other model a device still works with', async () => {
    const before = { ...PACKAGE, id: 'before', modelId: 'home', modelName: HOME.name };
    const next = { ...PACKAGE, requestedAt: '2026-12-11T10:00:00Z' };
    const glasses = { ...DEVICE, installedPackageId: 'before' };
    api.packages.mockResolvedValue([next, before]);
    api.devices.mockResolvedValue([glasses]);
    let chosen = await device.load();
    expect(chosen).toMatchObject({ model: { id: 'm1' }, state: 'ready' });
    expect(chosen.elsewhere).toEqual([{ device: glasses, package: before }]);

    const second = { ...DEVICE, id: 'dev2', installedPackageId: next.id };
    api.devices.mockResolvedValue([glasses, second]);
    chosen = await device.load();
    expect(chosen.state).toBe('installed');
    expect(chosen.elsewhere).toEqual([{ device: glasses, package: before }]);
  });

  it('knows which device has not taken the newest package, also without the delivery log', async () => {
    const next = { ...PACKAGE, id: 'p2', requestedAt: '2026-12-11T10:00:00Z' };
    const glasses = { ...DEVICE, installedPackageId: 'p1' };
    api.packages.mockResolvedValue([next, PACKAGE]);
    api.devices.mockResolvedValue([glasses]);
    api.deliveries.mockRejectedValueOnce(new Error('down'));
    // The model is there, only the last changes are not.
    expect(await device.load()).toMatchObject({
      state: 'installed',
      late: [{ device: glasses, refused: false }],
    });
  });

  it('calls the items of a shared model as its owner does', async () => {
    const shared = {
      ...PUBLISHED,
      name: 'bell, mug (v3)',
      title: '',
      labels: ['bell', 'mug'],
      classNames: { bell: 'Дзвінок', mug: 'Кухоль' },
    };
    api.models.mockResolvedValue([HOME, shared]);
    let chosen = await device.load();
    expect(device.title(shared, chosen)).toBe('Дзвінок, Кухоль, версія 3');
    expect(device.itemsOf(shared, chosen, 1)).toBe('Дзвінок і ще 1');
    expect(chosen.names.of('mug')).toBe('Чашка');

    api.packages.mockResolvedValue([PACKAGE]);
    chosen = await device.load();
    expect(chosen.names.of('mug')).toBe('Кухоль');
  });

  it('never calls an item by the word of another owner with the same key', async () => {
    const olena = { ...PUBLISHED, labels: ['mine'], classNames: { mine: 'Ключі Олени' } };
    const taras = { ...olena, id: 'm2', classNames: { mine: 'Ліки Тараса' } };
    const old = { ...olena, id: 'm3', name: 'mine (v3)', title: '', classNames: undefined };
    api.models.mockResolvedValue([olena, taras, old]);
    api.packages.mockResolvedValue([PACKAGE]);
    const chosen = await device.load();
    expect(chosen.model?.id).toBe(olena.id);
    expect(chosen.names.of('mine')).toBe('Ключі Олени');
    expect(device.itemsOf(taras, chosen, 5)).toBe('Ліки Тараса');
    // Nobody has told its names, so the key is all there is.
    expect(device.itemsOf(old, chosen, 5)).toBe('mine');
    expect(device.title(old, chosen)).toBe('mine, версія 3');
    expect(device.nameOf({ ...PACKAGE, modelId: 'm3', modelName: 'mine (v3)' }, chosen)).toBe(
      'mine',
    );
    expect(device.newItems(chosen)).toEqual(['Ліки Тараса', 'mine']);
  });

  it('tells what other models know and the chosen one does not', async () => {
    api.models.mockResolvedValue([
      PUBLISHED,
      HOME,
      { ...PUBLISHED, id: 'm2', labels: ['mug', 'uah-100'] },
    ]);
    expect(device.newItems(await device.load())).toEqual(['100 гривень', 'uah-500']);
    api.models.mockResolvedValue([]);
    expect(device.newItems(await device.load())).toEqual([]);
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

  it('turns everything on when the choice was made for a model that is gone', async () => {
    // The owner has stopped sharing it, and the page falls back to the ready-made one.
    api.packages.mockResolvedValue([{ ...PACKAGE, modelId: 'gone' }]);
    settings = { ...SETTINGS, activeClasses: ['bell'] };
    const chosen = await device.load();
    expect(chosen.model?.id).toBe('home');
    expect(chosen.active).toHaveLength(3);
    expect(chosen.silent).toEqual([]);

    await device.install(chosen, HOME);
    expect(api.saveConfig).toHaveBeenCalledWith(expect.objectContaining({ activeClasses: [] }));
  });

  it('keeps the choice when the package for another model is refused', async () => {
    settings = { ...SETTINGS, activeClasses: ['mug'] };
    const chosen = await device.load();
    const refused = new Error('no subscription');
    api.requestPackage.mockRejectedValueOnce(refused);

    await expect(device.install(chosen, PUBLISHED)).rejects.toBe(refused);
    expect(api.saveConfig).toHaveBeenLastCalledWith(
      expect.objectContaining({ activeClasses: ['mug'] }),
    );
  });

  it('puts back the choice as it was at the request, not when the page was opened', async () => {
    settings = { ...SETTINGS, activeClasses: ['mug'] };
    const chosen = await device.load();
    settings = { ...SETTINGS, activeClasses: ['keys'] };
    api.requestPackage.mockRejectedValueOnce(new Error('no subscription'));

    await expect(device.install(chosen, PUBLISHED)).rejects.toThrow();
    expect(api.saveConfig).toHaveBeenLastCalledWith(
      expect.objectContaining({ activeClasses: ['keys'] }),
    );
  });

  it('leaves a choice made while the package was being refused', async () => {
    settings = { ...SETTINGS, activeClasses: ['mug'] };
    const chosen = await device.load();
    api.requestPackage.mockImplementationOnce(async () => {
      api.config.mockResolvedValueOnce({ ...CONFIG, version: CONFIG.version + 1, settings });
      throw new Error('no subscription');
    });

    await expect(device.install(chosen, PUBLISHED)).rejects.toThrow();
    expect(api.saveConfig).toHaveBeenCalledTimes(1);
  });

  it('names a model by what it knows, and the ready-made one by itself', () => {
    const chosen = { models: [HOME], library: NAMES };
    expect(device.title(HOME, chosen)).toBe('Готова модель SensePath, версія 3');
    expect(device.title({ ...HOME, starter: false }, chosen)).toBe('Ключі, Чашка, версія 3');

    expect(device.title({ ...PUBLISHED, title: 'Кухня Олени' }, chosen)).toBe(
      'Кухня Олени, версія 3',
    );

    const ofHome = { ...PACKAGE, modelId: 'home', modelName: HOME.name };
    expect(device.nameOf(ofHome, chosen)).toBe('Готова модель SensePath');
    expect(device.nameOf({ ...ofHome, modelId: 'gone' }, chosen)).toBe('Ключі, Чашка');
  });

  it('has nothing to say without models', async () => {
    api.models.mockResolvedValue([]);
    expect(await device.load()).toMatchObject({ model: null, active: [], silent: [] });
  });
});
