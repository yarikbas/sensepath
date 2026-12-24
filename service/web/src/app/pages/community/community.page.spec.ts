import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { CONFIG, DEVICE, PACKAGE, PUBLISHED } from '../../../testing/devices';
import { translocoTesting } from '../../../testing/i18n';
import { ClassNameList, ClassNames } from '../../core/catalog/class-names';
import { DevicesApi } from '../../core/devices/devices-api';
import {
  Device,
  DevicePackage,
  PackageStatus,
  PublishedModel,
} from '../../core/devices/devices.models';
import { CommunityPage } from './community.page';

const WORKING: Device = { ...DEVICE, installedPackageId: PACKAGE.id };
const HOME: PublishedModel = {
  ...PUBLISHED,
  id: 'home',
  starter: true,
  labels: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'],
};

describe('CommunityPage', () => {
  const api = {
    models: vi.fn(),
    packages: vi.fn(),
    devices: vi.fn(),
    deliveries: async () => [],
    config: async () => CONFIG,
    requestPackage: vi.fn(),
  };

  async function setup(
    models: PublishedModel[] = [HOME, PUBLISHED],
    packages: DevicePackage[] = [PACKAGE],
    device = WORKING,
  ) {
    api.models.mockResolvedValue(models);
    api.packages.mockResolvedValue(packages);
    api.devices.mockResolvedValue([device]);
    api.requestPackage.mockReset().mockResolvedValue(PACKAGE);
    TestBed.configureTestingModule({
      imports: [CommunityPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: DevicesApi, useValue: api },
        { provide: ClassNames, useValue: { load: async () => new ClassNameList() } },
      ],
    });
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(CommunityPage);
    const settle = async () => {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    await settle();
    return { el: fixture.nativeElement as HTMLElement, router, settle };
  }

  it('tells what each model knows and which one is on the device', async () => {
    const { el } = await setup();
    const [first, second] = [...el.querySelectorAll('section')].map((s) =>
      s.textContent!.replace(/\s+/g, ' '),
    );
    expect(first).toContain('Готова модель SensePath, версія 3');
    expect(first).toContain('a, b, c, d, e, f, g і ще 2');
    expect(first).not.toContain('Встановлено на пристрої');
    expect(second).toContain('Гроші, версія 3');
    expect(second).toContain('Для магазину. Автор: Олена.');
    expect(second).toContain('Знаходить приблизно 8 з 10 речей.');
    expect(second).toContain('правильно приблизно 9 з 10');
    expect(second).toContain('Часто помиляється або не помічає: uah-500');
    expect(second).toContain('Встановлено на пристрої');
  });

  it('offers to install only what is not on the device yet', async () => {
    const { el } = await setup();
    const [first, second] = el.querySelectorAll('section');
    expect(first.querySelector('button')).not.toBeNull();
    expect(second.querySelector('button')).toBeNull();
    expect(second.querySelector('a')?.getAttribute('href')).toBe('/device/model');
  });

  it('does not say that a new person has chosen the ready-made model', async () => {
    const { el } = await setup([HOME, PUBLISHED], [], DEVICE);
    expect(el.querySelector('.state')).toBeNull();
    expect(el.querySelectorAll('button.install').length).toBe(2);
  });

  it('says how far the chosen model is while the device has not reported it', async () => {
    const chosen = async (status: PackageStatus) => {
      TestBed.resetTestingModule();
      const { el } = await setup([PUBLISHED], [{ ...PACKAGE, status }], DEVICE);
      expect(el.textContent).not.toContain('Встановлено на пристрої');
      return el;
    };
    const building = await chosen('Requested');
    expect(building.textContent).toContain('Вибрано. Пакет для пристрою ще готується.');
    expect(building.querySelector('button')).toBeNull();
    expect(building.querySelector('a')!.getAttribute('href')).toBe('/packages');

    const ready = await chosen('Ready');
    expect(ready.textContent).toContain('пристрій ще не повідомив, що встановив модель');
    expect(ready.querySelector('button')).toBeNull();
    expect(ready.querySelector('a')!.getAttribute('href')).toBe('/packages');

    const removed = await chosen('Removed');
    expect(removed.textContent).toContain('пакет видалено');
    expect(removed.querySelector('button.install')).not.toBeNull();
  });

  it('offers one ready-made model, the newest', async () => {
    const old = { ...HOME, id: 'old', version: 1, publishedAt: '2026-11-01T10:00:00Z' };
    const older = { ...old, id: 'older', version: 0, publishedAt: '2026-10-01T10:00:00Z' };
    const headings = (el: HTMLElement) =>
      [...el.querySelectorAll('h2')].map((h) => h.textContent!.trim());
    const { el } = await setup([old, HOME, older, PUBLISHED]);
    expect(headings(el)).toEqual(['Готова модель SensePath, версія 3', 'Гроші, версія 3']);

    // Whoever has an older one still sees what they have.
    TestBed.resetTestingModule();
    const having = await setup([old, HOME, older], [{ ...PACKAGE, modelId: 'old' }]);
    expect(headings(having.el)).toEqual([
      'Готова модель SensePath, версія 1',
      'Готова модель SensePath, версія 3',
    ]);
  });

  it('names the device that still works with the model before', async () => {
    const next = { ...PACKAGE, id: 'p2', modelId: 'home', requestedAt: '2026-12-11T10:00:00Z' };
    const { el } = await setup([HOME, PUBLISHED], [next, PACKAGE]);
    const [first, second] = el.querySelectorAll('section');
    expect(first.textContent).toContain('пристрій ще не повідомив');
    expect(second.textContent).toContain('Пристрій «Окуляри» востаннє повідомляв про цю модель.');
    expect(second.querySelector('button.install')).not.toBeNull();
  });

  it('installs a model and goes on to its package', async () => {
    const { el, router, settle } = await setup();
    const button = el.querySelector<HTMLButtonElement>('button.install')!;
    expect(button.getAttribute('aria-label')).toBe(
      'Встановити модель «Готова модель SensePath, версія 3»',
    );
    button.click();
    await settle();
    expect(api.requestPackage).toHaveBeenCalledWith('home');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/packages');
  });

  it('stays and says why when the model cannot be installed', async () => {
    const { el, router, settle } = await setup();
    api.requestPackage.mockRejectedValue(new HttpErrorResponse({ status: 402 }));
    el.querySelector<HTMLButtonElement>('button.install')!.click();
    await settle();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(el.querySelector('[role=alert]')!.textContent).toContain('оплатіть підписку');
  });

  it('is honest about models nobody checked and about the yard', async () => {
    const { el } = await setup([{ ...PUBLISHED, quality: null, purpose: 'Yard', mine: true }]);
    const text = el.querySelector('section')!.textContent!;
    expect(text).toContain('Ваша модель.');
    expect(text).toContain('ще не перевіряли детально');
    expect(text).toContain('не попереджає про перешкоди');
  });

  it('gives five models at a time and finds those for one purpose', async () => {
    const many = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
      ...PUBLISHED,
      id: `m${n}`,
      purpose: n === 7 ? ('Yard' as const) : ('Kitchen' as const),
    }));
    const { el, settle } = await setup(many);
    const count = () => el.querySelectorAll('section').length;
    expect(count()).toBe(5);
    el.querySelector<HTMLButtonElement>('button.more')!.click();
    await settle();
    expect(count()).toBe(7);
    expect(el.querySelector('button.more')).toBeNull();

    const filter = el.querySelector('select')!;
    expect([...filter.options].map((o) => o.text.trim())).toEqual([
      'Будь-що',
      'Для кухні',
      'Для двору',
    ]);
    filter.value = 'Yard';
    filter.dispatchEvent(new Event('change'));
    await settle();
    expect(count()).toBe(1);
  });

  it('says so when nobody has shared a model yet', async () => {
    const { el } = await setup([]);
    expect(el.querySelector('.empty')).not.toBeNull();
  });
});
