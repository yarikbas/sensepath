import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PACKAGES_POLL_MS, PackagesPage } from './packages.page';
import { SAVE_FILE } from '../../core/ui/save-file';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { DevicesApi } from '../../core/devices/devices-api';
import { DevicePackage } from '../../core/devices/devices.models';
import { CONFIG, DEVICE, PACKAGE, PUBLISHED } from '../../../testing/devices';
import { translocoTesting } from '../../../testing/i18n';
import { openPart } from '../../../testing/steps';
import { later } from '../../../testing/later';

describe('PackagesPage', () => {
  const api = {
    models: vi.fn(),
    packages: vi.fn(),
    devices: async () => [DEVICE],
    deliveries: async () => [],
    config: async () => CONFIG,
    personalItems: vi.fn(),
    requestPackage: vi.fn(),
    packageFile: vi.fn(),
  };
  const saveFile = vi.fn();
  beforeEach(() => {
    api.personalItems.mockReset().mockResolvedValue([]);
  });
  let models = [PUBLISHED];
  beforeEach(() => (models = [PUBLISHED]));
  const waiting: DevicePackage = {
    ...PACKAGE,
    id: 'p2',
    status: 'Requested',
    sizeBytes: null,
    sha256: null,
    readyAt: null,
  };

  async function setup(...packageAnswers: DevicePackage[][]) {
    api.models.mockReset().mockResolvedValue(models);
    api.packages.mockReset();
    for (const a of packageAnswers) {
      api.packages.mockResolvedValueOnce(a);
    }
    api.packages.mockResolvedValue(packageAnswers[packageAnswers.length - 1]);
    api.requestPackage.mockReset();
    api.packageFile.mockReset();
    saveFile.mockReset();
    await TestBed.configureTestingModule({
      imports: [PackagesPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: DevicesApi, useValue: api },
        {
          provide: CatalogApi,
          useValue: {
            listClasses: async () => [{ id: 'c1', key: 'keys', name: 'Ключі', library: true }],
          },
        },
        { provide: PACKAGES_POLL_MS, useValue: 10 },
        { provide: SAVE_FILE, useValue: saveFile },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PackagesPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('builds from the model of the device and lists the packages', async () => {
    const { fixture, el } = await setup([PACKAGE]);
    fixture.destroy();

    expect(el.textContent).toContain('модель «Гроші, версія 3»');
    const row = el.querySelector('ul.packages > li')!;
    expect(row.textContent).toContain('v3');
    expect(row.textContent).toContain('Готовий');
    expect(row.textContent).toContain('2,4 МБ');
  });

  it('names the own items that the package will not have', async () => {
    api.personalItems.mockResolvedValue([
      {
        id: 'i1',
        name: 'Мій термос',
        classKey: 'thermos',
        photos: 3,
        readyAt: '2026-12-10T09:00:00Z',
      },
      {
        id: 'i2',
        name: 'Моя сотня',
        classKey: 'uah-100',
        photos: 3,
        readyAt: '2026-12-10T09:00:00Z',
      },
    ]);
    const { fixture, el } = await setup([PACKAGE]);
    fixture.destroy();
    const note = el.querySelector('.left-out')!;
    expect(note.textContent).toContain('Не потраплять: Мій термос.');
    expect(note.textContent).not.toContain('Моя сотня');
    expect(note.querySelector('a')!.getAttribute('href')).toBe('/device/model/items');
  });

  it('works without the list of own items', async () => {
    api.personalItems.mockRejectedValue(new Error('down'));
    const { fixture, el } = await setup([PACKAGE]);
    fixture.destroy();
    expect(el.querySelector('button.build')).not.toBeNull();
    expect(el.querySelector('.left-out')).toBeNull();
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('says so when there is no model to build from', async () => {
    models = [];
    const { fixture, el } = await setup([]);
    fixture.destroy();
    expect(el.textContent).toContain('потрібна модель');
    expect(el.querySelector('button.build')).toBeNull();
  });

  it('tells at once about a package that another page has just asked for', async () => {
    const { fixture, el } = await setup([waiting]);
    fixture.destroy();
    expect(el.querySelector('.packages-status')!.textContent).toContain('Збираємо пакет «Гроші»');
  });

  it('requests a package and follows it until it is ready', async () => {
    const { fixture, el } = await setup(
      [],
      [waiting],
      [{ ...waiting, status: 'Ready', sizeBytes: 1000, readyAt: '2026-12-10T10:00:05Z' }],
    );
    api.requestPackage.mockResolvedValue(waiting);

    el.querySelector<HTMLButtonElement>('button.build')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(api.requestPackage).toHaveBeenCalledWith('m1');
    expect(el.querySelector('ul.packages')!.textContent).toContain('Збирається');

    await vi.waitFor(() => expect(api.packages).toHaveBeenCalledTimes(3));
    await new Promise((r) => setTimeout(r, 50));
    fixture.detectChanges();
    fixture.destroy();

    expect(api.packages).toHaveBeenCalledTimes(3);
    expect(el.querySelector('ul.packages')!.textContent).toContain('Готовий');
  });

  it('follows a new package also when an older list comes after it', async () => {
    const { fixture, el } = await setup([{ ...waiting, id: 'p1' }]);
    const old = later<DevicePackage[]>();
    const asked = api.packages.mock.calls.length;
    api.packages
      .mockReturnValueOnce(old.promise)
      .mockResolvedValue([{ ...PACKAGE, id: 'p2' }, PACKAGE]);
    await vi.waitFor(() => expect(api.packages.mock.calls.length).toBeGreaterThan(asked));

    api.requestPackage.mockImplementation(async () => {
      setTimeout(() => old.resolve([PACKAGE]));
      return waiting;
    });
    el.querySelector<HTMLButtonElement>('button.build')!.click();

    await vi.waitFor(() => {
      fixture.detectChanges();
      const rows = [...el.querySelectorAll('ul.packages > li')];
      expect(rows.map((r) => r.textContent!.includes('Готовий'))).toEqual([true, true]);
    });
    fixture.destroy();
  });

  it('downloads a ready package as a named zip', async () => {
    const { fixture, el } = await setup([PACKAGE]);
    const zip = new Blob(['zip']);
    api.packageFile.mockResolvedValue(zip);

    el.querySelector<HTMLButtonElement>('button.download')!.click();
    await fixture.whenStable();
    fixture.destroy();

    expect(api.packageFile).toHaveBeenCalledWith('p1');
    expect(saveFile).toHaveBeenCalledWith(zip, 'sensepath-hroshi-v3-p1.zip');
  });

  it('shows names of classes instead of their keys, and the version once', async () => {
    models = [{ ...PUBLISHED, title: '' }];
    const { fixture, el } = await setup([
      { ...PACKAGE, modelName: 'keys, my-mug (v1)', modelVersion: 1 },
    ]);
    fixture.destroy();
    const name = el.querySelector('ul.packages h3')!.textContent!.trim();
    expect(name).toBe('Ключі, my-mug · v1');
  });

  it('keeps the keyboard focus on the download button', async () => {
    const { fixture, el } = await setup([PACKAGE]);
    document.body.append(el);
    await openPart(fixture, 'list');
    let answer: (b: Blob) => void = () => undefined;
    api.packageFile.mockReturnValue(new Promise((r) => (answer = r)));
    const button = el.querySelector<HTMLButtonElement>('button.download')!;

    button.focus();
    button.click();
    fixture.detectChanges();
    // A really disabled button would lose the focus in a browser.
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    button.click();
    answer(new Blob(['zip']));
    await fixture.whenStable();

    expect(api.packageFile).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(button);
    fixture.destroy();
    el.remove();
  });

  it('shows why a package failed', async () => {
    const { fixture, el } = await setup([
      { ...PACKAGE, status: 'Failed', error: 'Model file not found' },
    ]);
    fixture.destroy();

    expect(el.querySelector('ul.packages')!.textContent).toContain('Model file not found');
    expect(el.querySelector('button.download')).toBeNull();
  });

  it('says why a package is gone and offers no download', async () => {
    const { el } = await setup([{ ...PACKAGE, status: 'Removed', sizeBytes: null }]);
    const row = el.querySelector('ul.packages > li')!;
    expect(row.textContent).toContain('Видалено');
    expect(row.textContent).toContain('Зберіть новий');
    expect(row.querySelector('button.download')).toBeNull();
  });

  it('gives plain advice when there is no technical reason to show', async () => {
    const { fixture, el } = await setup([{ ...PACKAGE, status: 'Failed', error: null }]);
    fixture.destroy();

    expect(el.querySelector('ul.packages')!.textContent).toContain('Спробуйте зібрати ще раз.');
  });

  it.each([
    ['Ready', 'Пакет «Гроші», версія 3, готовий'],
    ['Failed', 'Не вдалося зібрати пакет «Гроші», версія 3'],
  ] as const)('says aloud when a package becomes %s', async (status, words) => {
    const { fixture, el } = await setup(
      [PACKAGE],
      [PACKAGE, waiting],
      [PACKAGE, { ...waiting, status }],
    );
    api.requestPackage.mockResolvedValue(waiting);
    const said = () => el.querySelector('[role="status"].packages-status')!.textContent!.trim();
    // Old packages are no news.
    expect(said()).toBe('');

    el.querySelector<HTMLButtonElement>('button.build')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(said()).toContain('Збираємо пакет «Гроші», версія 3');

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(said()).toContain(words);
    });
    fixture.destroy();
  });
});
