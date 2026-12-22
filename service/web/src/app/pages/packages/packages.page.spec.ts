import { TestBed } from '@angular/core/testing';
import { PACKAGES_POLL_MS, PackagesPage, SAVE_FILE } from './packages.page';
import { DevicesApi } from '../../core/devices/devices-api';
import { DevicePackage } from '../../core/devices/devices.models';
import { PACKAGE, PUBLISHED } from '../../../testing/devices';
import { translocoTesting } from '../../../testing/i18n';

describe('PackagesPage', () => {
  const api = { models: vi.fn(), packages: vi.fn(), requestPackage: vi.fn(), packageFile: vi.fn() };
  const saveFile = vi.fn();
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
        { provide: DevicesApi, useValue: api },
        { provide: PACKAGES_POLL_MS, useValue: 10 },
        { provide: SAVE_FILE, useValue: saveFile },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PackagesPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('lists published models and built packages', async () => {
    const { fixture, el } = await setup([PACKAGE]);
    fixture.destroy();

    expect(el.querySelector('.models')!.textContent).toContain('Гроші');
    expect(el.querySelector('.models')!.textContent).toContain('82%');
    const row = el.querySelector('table.packages tbody tr')!;
    expect(row.textContent).toContain('v3');
    expect(row.textContent).toContain('Готовий');
    expect(row.textContent).toContain('2,4 МБ');
  });

  it('presents the ready-made model as the one to start with', async () => {
    models = [{ ...PUBLISHED, starter: true }, PUBLISHED];
    const { fixture, el } = await setup([PACKAGE]);
    fixture.destroy();

    const items = [...el.querySelectorAll('.models li')].map((i) => i.textContent);
    expect(items[0]).toContain('Готова модель SensePath · v3');
    expect(items[0]).toContain('стандартними');
    expect(items[1]).not.toContain('Готова модель');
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
    expect(el.querySelector('table.packages')!.textContent).toContain('Збирається');

    await vi.waitFor(() => expect(api.packages).toHaveBeenCalledTimes(3));
    await new Promise((r) => setTimeout(r, 50));
    fixture.detectChanges();
    fixture.destroy();

    expect(api.packages).toHaveBeenCalledTimes(3);
    expect(el.querySelector('table.packages')!.textContent).toContain('Готовий');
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

  it('shows why a package failed', async () => {
    const { fixture, el } = await setup([
      { ...PACKAGE, status: 'Failed', error: 'Model file not found' },
    ]);
    fixture.destroy();

    expect(el.querySelector('table.packages')!.textContent).toContain('Model file not found');
    expect(el.querySelector('button.download')).toBeNull();
  });

  it('says why a package is gone and offers no download', async () => {
    const { el } = await setup([{ ...PACKAGE, status: 'Removed', sizeBytes: null }]);
    const row = el.querySelector('table.packages tbody tr')!;
    expect(row.textContent).toContain('Видалено');
    expect(row.textContent).toContain('Зберіть новий');
    expect(row.querySelector('button.download')).toBeNull();
  });

  it('gives plain advice when there is no technical reason to show', async () => {
    const { fixture, el } = await setup([{ ...PACKAGE, status: 'Failed', error: null }]);
    fixture.destroy();

    expect(el.querySelector('table.packages')!.textContent).toContain('Спробуйте зібрати ще раз.');
  });
});
