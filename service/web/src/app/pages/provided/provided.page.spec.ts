import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CONFIG, DEVICE, PUBLISHED, SETTINGS } from '../../../testing/devices';
import { translocoTesting } from '../../../testing/i18n';
import { ClassNameList, ClassNames } from '../../core/catalog/class-names';
import { DevicesApi } from '../../core/devices/devices-api';
import { DeviceSettings, PublishedModel } from '../../core/devices/devices.models';
import { ProvidedPage } from './provided.page';

const HOME: PublishedModel = { ...PUBLISHED, starter: true, labels: ['keys', 'mug', 'bottle'] };
const NAMES = new ClassNameList(
  new Map([
    ['keys', 'Ключі'],
    ['mug', 'Чашка'],
    ['bottle', 'Пляшка'],
  ]),
);

describe('ProvidedPage', () => {
  let settings: DeviceSettings;
  const api = {
    models: vi.fn(),
    packages: async () => [],
    devices: async () => [DEVICE],
    deliveries: async () => [],
    config: async () => ({ ...CONFIG, settings }),
    saveConfig: vi.fn(async (s: DeviceSettings) => ({ ...CONFIG, settings: s })),
  };

  async function setup(activeClasses: string[], models = [HOME]) {
    settings = { ...SETTINGS, activeClasses };
    api.saveConfig.mockClear();
    api.models.mockResolvedValue(models);
    TestBed.configureTestingModule({
      imports: [ProvidedPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: DevicesApi, useValue: api },
        { provide: ClassNames, useValue: { load: async () => NAMES } },
      ],
    });
    const fixture = TestBed.createComponent(ProvidedPage);
    const settle = async () => {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    await settle();
    return { el: fixture.nativeElement as HTMLElement, settle };
  }

  it('turns on the marked items that the model knows', async () => {
    const { el, settle } = await setup(['mug']);
    const labels = [...el.querySelectorAll('label')];
    expect(labels.map((l) => l.textContent!.trim())).toEqual(['Ключі', 'Пляшка']);

    el.querySelector<HTMLButtonElement>('button')!.click();
    await settle();
    expect(el.querySelector('[role=alert]')!.textContent).toContain('позначте хоча б один');

    labels[0].querySelector('input')!.click();
    el.querySelector<HTMLButtonElement>('button')!.click();
    await settle();
    expect(api.saveConfig).toHaveBeenCalledWith({ ...SETTINGS, activeClasses: ['keys', 'mug'] });
    expect(el.querySelector('[role=status]')!.textContent).toContain('Додано: Ключі.');
    expect(el.querySelector('[role=alert]')).toBeNull();
    expect(el.querySelector('a[href="/device/model/items"]')).not.toBeNull();
    expect(el.querySelectorAll('label')).toHaveLength(1);
  });

  it('leads to other models when everything is on already', async () => {
    const { el } = await setup([], [HOME, { ...PUBLISHED, id: 'm2' }]);
    expect(el.querySelector('form')).toBeNull();
    // Whether the device says them already depends on its last package.
    expect(el.querySelector('.all-on')!.textContent).toContain('Усі предмети');
    expect(el.textContent).not.toContain('Пристрій уже називає');
    expect(el.querySelector('.others')!.textContent).toContain('uah-100, uah-500');
    expect(el.querySelector('a[href="/device/community"]')).not.toBeNull();
  });
});
