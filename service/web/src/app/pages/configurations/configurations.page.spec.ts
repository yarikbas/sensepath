import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { fakeAuth } from '../../../testing/auth';
import { CONFIG, CONFIGURATION, DEVICE, PACKAGE } from '../../../testing/devices';
import { translocoTesting } from '../../../testing/i18n';
import { fakeCatalog } from '../../../testing/things';
import { AuthService } from '../../core/auth/auth.service';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { ConfigurationDraft } from '../../core/configurations/draft';
import { DevicesApi } from '../../core/devices/devices-api';
import { Configuration } from '../../core/devices/devices.models';
import { ConfigurationsPage } from './configurations.page';

describe('ConfigurationsPage', () => {
  async function setup(
    configurations: Configuration[],
    begin?: (draft: ConfigurationDraft) => void,
  ) {
    sessionStorage.clear();
    const api = {
      configurations: async () => configurations,
      devices: async () => [{ ...DEVICE, installedPackageId: 'p1' }],
      packages: async () => [{ ...PACKAGE, configurationId: 'c1', configurationRevision: 2 }],
      config: async () => CONFIG,
      deliveries: async () => [],
      personalItems: async () => [],
    };
    TestBed.configureTestingModule({
      imports: [ConfigurationsPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: fakeAuth('user') },
        { provide: CatalogApi, useValue: fakeCatalog() },
        { provide: DevicesApi, useValue: api },
      ],
    });
    begin?.(TestBed.inject(ConfigurationDraft));
    const fixture = TestBed.createComponent(ConfigurationsPage);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('tells about each one how much is in it and where it works', async () => {
    const training = {
      things: ['vinyk'],
      expectedAt: '2099-01-01T10:00:00Z',
      finishedAt: null,
      demo: true,
    };
    const other = { ...CONFIGURATION, id: 'c2', name: 'Дача', things: ['vinyk', 'keys'], training };
    const el = await setup([CONFIGURATION, other]);
    const [home, country] = [...el.querySelectorAll('.mine li')];
    expect(home.querySelector('a')!.getAttribute('href')).toBe('/configurations/c1');
    expect(home.querySelector('p')!.textContent).toBe(
      'Речей у ній: 3. Працює на пристрої Окуляри.',
    );
    expect(country.textContent).toContain('Модель вчиться знаходити: Віник');
  });

  it('starts with the first one', async () => {
    const el = await setup([]);
    expect(el.querySelector('.empty')!.textContent).toContain('Конфігурацій ще немає');
    expect(el.querySelector('.mat-mdc-unelevated-button')!.getAttribute('href')).toBe(
      '/configurations/new',
    );
  });

  it('keeps a new one that was left before saving', async () => {
    const el = await setup([], (draft) => draft.begin('Дім', 'm1', ['keys']));
    expect(el.querySelector('.mine a')!.getAttribute('href')).toBe('/configurations/draft');
    expect(el.querySelector('.mine')!.textContent).toContain('Ще не збережено');
  });
});
