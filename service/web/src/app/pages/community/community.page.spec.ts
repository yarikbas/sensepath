import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { CONFIG, PACKAGE, PUBLISHED } from '../../../testing/devices';
import { translocoTesting } from '../../../testing/i18n';
import { ClassNameList, ClassNames } from '../../core/catalog/class-names';
import { DevicesApi } from '../../core/devices/devices-api';
import { DevicePackage, PublishedModel } from '../../core/devices/devices.models';
import { CommunityPage } from './community.page';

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
    config: async () => CONFIG,
    requestPackage: vi.fn(),
  };

  async function setup(
    models: PublishedModel[] = [HOME, PUBLISHED],
    packages: DevicePackage[] = [PACKAGE],
  ) {
    api.models.mockResolvedValue(models);
    api.packages.mockResolvedValue(packages);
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
    const [first, second] = [...el.querySelectorAll('section')].map((s) => s.textContent!);
    expect(first).toContain('Готова модель SensePath, версія 3');
    expect(first).toContain('a, b, c, d, e, f, g і ще 2');
    expect(first).not.toContain('Зараз вибрано');
    expect(second).toContain('Гроші, версія 3');
    expect(second).toContain('Правильність: 82%');
    expect(second).toContain('Зараз вибрано');
  });

  it('offers to install only what is not on the device yet', async () => {
    const { el } = await setup();
    const [first, second] = el.querySelectorAll('section');
    expect(first.querySelector('button')).not.toBeNull();
    expect(second.querySelector('button')).toBeNull();
    expect(second.querySelector('a')?.getAttribute('href')).toBe('/device/model');
  });

  it('does not say that a new person has chosen the ready-made model', async () => {
    const { el } = await setup([HOME, PUBLISHED], []);
    expect(el.textContent).not.toContain('Зараз вибрано');
    expect(el.querySelectorAll('button.install').length).toBe(2);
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

  it('says so when nobody has shared a model yet', async () => {
    const { el } = await setup([]);
    expect(el.querySelector('.empty')).not.toBeNull();
  });
});
