import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { CONFIG, DEVICE, PACKAGE, PUBLISHED, SETTINGS } from '../../../testing/devices';
import { translocoTesting } from '../../../testing/i18n';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { DevicesApi } from '../../core/devices/devices-api';
import { Delivery, DeviceSettings } from '../../core/devices/devices.models';
import { ItemsPage } from './items.page';

describe('ItemsPage', () => {
  let settings: DeviceSettings;
  const catalog = { listDatasets: vi.fn(), listClasses: vi.fn() };
  const devices = {
    models: vi.fn(),
    packages: vi.fn(async () => [PACKAGE]),
    devices: vi.fn(async () => [{ ...DEVICE, installedPackageId: PACKAGE.id as string | null }]),
    config: async () => ({ ...CONFIG, settings }),
    saveConfig: vi.fn(async (s: DeviceSettings) => ({ ...CONFIG, settings: (settings = s) })),
    requestPackage: vi.fn(async () => PACKAGE),
    personalItems: vi.fn(),
    deliveries: vi.fn(async (): Promise<Delivery[]> => []),
  };

  beforeEach(() => {
    settings = SETTINGS;
    devices.saveConfig.mockClear();
    devices.requestPackage.mockClear();
    devices.models.mockResolvedValue([PUBLISHED]);
    devices.personalItems.mockResolvedValue([
      {
        id: 'k',
        name: 'Мої ключі',
        classKey: 'uah-100',
        photos: 3,
        readyAt: '2026-12-10T09:00:00Z',
      },
    ]);
    catalog.listDatasets.mockResolvedValue({
      items: [
        { id: 'k', name: 'Мої ключі', status: 'Ready' },
        { id: 'c', name: 'Моя чашка', status: 'Draft' },
      ],
    });
    catalog.listClasses.mockResolvedValue([
      { id: 'c2', key: 'uah-100', name: '100 гривень', library: true },
    ]);
  });

  async function setup() {
    TestBed.configureTestingModule({
      imports: [ItemsPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: CatalogApi, useValue: catalog },
        { provide: DevicesApi, useValue: devices },
      ],
    });
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ItemsPage);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    const settle = async () => {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    await settle();
    const known = () =>
      [...el.querySelectorAll<HTMLElement>('.known button')].map((b) =>
        b.getAttribute('aria-label')!.replace('Прибрати: ', ''),
      );
    return { fixture, el, router, settle, known };
  }

  it('lists what the model knows and the own items of the person', async () => {
    const { fixture, el, known } = await setup();
    expect(known()).toEqual(['100 гривень', 'uah-500']);
    expect(el.textContent).toContain('Модель на пристрої: Гроші, версія 3.');
    expect(catalog.listDatasets).toHaveBeenCalledWith({ kind: 'personal', pageSize: 100 });
    const own = [...el.querySelectorAll('.own li')].map((li) => li.textContent!.trim());
    expect(own[0]).toMatch(/^Мої ключі\s+готовий$/);
    expect(own[1]).toContain('додайте фото');
    const links = [...el.querySelectorAll('.own a')].map((a) => a.getAttribute('href'));
    expect(links.slice(0, 2)).toEqual(['/datasets/k', '/datasets/c?part=photos']);
    fixture.destroy();
  });

  it.each([
    ['keys', [], 'модель цього виду не знає'],
    ['uah-500', ['uah-100'], 'про цей вид пристрій мовчить'],
  ])('says why an own item of the kind %s is not recognised', async (classKey, active, why) => {
    settings = { ...SETTINGS, activeClasses: active };
    devices.personalItems.mockResolvedValue([
      { id: 'k', name: 'Мої ключі', classKey, photos: 3, readyAt: '2026-12-10T09:00:00Z' },
    ]);
    const { fixture, el } = await setup();
    const own = [...el.querySelectorAll('.own li')].map((li) => li.textContent!);
    expect(own[0]).toContain(why);
    expect(own[1]).toContain('додайте фото');
    fixture.destroy();
  });

  it('shows own items also when their kinds are not known', async () => {
    devices.personalItems.mockRejectedValue(new Error('down'));
    const { fixture, el } = await setup();
    expect(el.querySelector('.own li')!.textContent!.trim()).toMatch(/готовий$/);
    expect(el.querySelector('[role="alert"]')).toBeNull();
    fixture.destroy();
  });

  it('does not say that a model is on the device before the first package', async () => {
    devices.packages.mockResolvedValueOnce([]);
    const { fixture, el } = await setup();
    expect(el.textContent).not.toContain('Модель на пристрої');
    expect(el.textContent).toContain('Гроші, версія 3. Її ще не встановлено');
    fixture.destroy();
  });

  it('says that the device has not reported the model yet, and what it had before', async () => {
    const before = { ...PACKAGE, id: 'before', modelId: 'gone', modelName: 'uah-100 (v2)' };
    devices.packages.mockResolvedValueOnce([PACKAGE, before]);
    devices.devices.mockResolvedValueOnce([{ ...DEVICE, installedPackageId: 'before' }]);
    const { fixture, el } = await setup();
    expect(el.textContent).not.toContain('Модель на пристрої');
    expect(el.textContent).toContain(
      'Вибрана модель: Гроші, версія 3. Пакет готовий, але пристрій ще не повідомив',
    );
    expect(el.textContent).toContain(
      'Пристрій «Окуляри» востаннє повідомляв про іншу модель: 100 гривень.',
    );
    fixture.destroy();
  });

  it('removes an item, says so and keeps the last one', async () => {
    const { fixture, el, settle, known } = await setup();
    const remove = () => el.querySelector<HTMLButtonElement>('.known button')!;
    expect(remove().getAttribute('aria-label')).toBe('Прибрати: 100 гривень');
    remove().focus();
    remove().click();
    await settle();
    expect(devices.saveConfig).toHaveBeenCalledWith({ ...SETTINGS, activeClasses: ['uah-500'] });
    expect(known()).toEqual(['uah-500']);
    expect(el.querySelector('.mat-mdc-unelevated-button')!.textContent).toContain(
      'Оновити пристрій',
    );
    const status = el.querySelector('[role=status]')!;
    expect(status.textContent).toContain('Прибрано: 100 гривень');
    expect(document.activeElement).toBe(status);

    remove().click();
    await settle();
    expect(status.textContent).toContain('останній предмет');
    expect(devices.saveConfig).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });

  it('says what the device has not got yet, also after a change on the page', async () => {
    const { fixture, el, settle } = await setup();
    expect(el.querySelector('.behind')).toBeNull();
    devices.saveConfig.mockResolvedValueOnce({
      ...CONFIG,
      version: 2,
      settings: { ...SETTINGS, activeClasses: ['uah-500'] },
    });
    el.querySelector<HTMLButtonElement>('.known button')!.click();
    await settle();
    expect(el.querySelector('.behind')!.textContent).toContain('змінені налаштування');
    fixture.destroy();
  });

  it('says which device does not work with the chosen items yet, and which could not', async () => {
    const next = { ...PACKAGE, id: 'p2', requestedAt: '2026-12-11T10:00:00Z' };
    devices.packages.mockResolvedValueOnce([next, PACKAGE]);
    const first = await setup();
    expect(first.el.querySelector('.late')!.textContent).toContain(
      '«Окуляри» ще працює з попереднім пакетом',
    );
    first.fixture.destroy();
    TestBed.resetTestingModule();

    devices.packages.mockResolvedValueOnce([next, PACKAGE]);
    devices.deliveries.mockResolvedValueOnce([
      { deviceId: 'dev1', packageId: 'p2', kind: 'Failed', detail: null, at: '' },
    ]);
    const second = await setup();
    expect(second.el.querySelector('.late')!.textContent).toContain('не зміг запустити');
    second.fixture.destroy();
  });

  it('names the new own items and offers a newer ready-made model', async () => {
    const old = { ...PUBLISHED, starter: true };
    devices.models.mockResolvedValue([
      { ...old, id: 'm2', version: 4, publishedAt: '2026-12-20T08:00:00Z' },
      old,
    ]);
    devices.personalItems.mockResolvedValue([
      {
        id: 'n',
        name: 'Мій гаманець',
        classKey: 'uah-100',
        photos: 3,
        readyAt: '2026-12-10T09:00:00Z',
      },
    ]);
    const { fixture, el } = await setup();
    expect(el.querySelector('.behind')!.textContent).toContain('Мій гаманець');
    expect(el.querySelector('.newer')!.textContent).toContain('новіша готова модель');
    expect(el.querySelector('.newer a')!.getAttribute('href')).toBe('/device/community');
    fixture.destroy();
  });

  it('sends the changes to the device with a new package', async () => {
    const { fixture, el, settle, router } = await setup();
    el.querySelector<HTMLButtonElement>('button.update')!.click();
    await settle();
    expect(devices.requestPackage).toHaveBeenCalledWith('m1');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/packages');
    fixture.destroy();
  });

  it('shows the own items also when the devices service is down', async () => {
    devices.models.mockRejectedValue(new HttpErrorResponse({ status: 503 }));
    const { fixture, el } = await setup();
    expect(el.querySelector('[role=alert]')!.textContent).toContain('тимчасово недоступний');
    expect(el.textContent).toContain('Мої ключі');
    expect(el.querySelector('button.update')).toBeNull();
    fixture.destroy();
  });

  it('explains why there is nothing yet', async () => {
    devices.models.mockResolvedValue([]);
    catalog.listDatasets.mockResolvedValue({ items: [] });
    const { fixture, el } = await setup();
    expect(el.textContent).toContain('Моделі для вашого пристрою ще немає');
    expect(el.textContent).toContain('Власних предметів ще немає');
    fixture.destroy();
  });
});
