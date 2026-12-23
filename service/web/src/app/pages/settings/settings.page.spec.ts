import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { SettingsPage } from './settings.page';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { DevicesApi } from '../../core/devices/devices-api';
import { PageVoiceHandler, VoiceControlService } from '../../core/voice/voice-control.service';
import { CONFIG, PUBLISHED, SETTINGS } from '../../../testing/devices';
import { translocoTesting } from '../../../testing/i18n';

describe('SettingsPage', () => {
  const api = { config: vi.fn(), saveConfig: vi.fn(), models: vi.fn() };
  const catalog = { listClasses: vi.fn() };
  let handler: PageVoiceHandler | null;
  const removed = vi.fn();
  const voice = {
    setPageHandler: (h: PageVoiceHandler) => {
      handler = h;
      return removed;
    },
  };

  async function setup() {
    handler = null;
    removed.mockReset();
    api.config.mockReset().mockResolvedValue(CONFIG);
    api.models
      .mockReset()
      .mockResolvedValue([
        PUBLISHED,
        { ...PUBLISHED, id: 'm2', labels: ['keys', 'uah-100', 'uah-20'] },
      ]);
    catalog.listClasses.mockReset().mockResolvedValue([
      { id: 'c1', key: 'keys', name: 'Ключі', library: true },
      { id: 'c2', key: 'uah-100', name: '100 гривень', library: true },
      { id: 'c3', key: 'uah-20', name: '20 гривень', library: true },
    ]);
    api.saveConfig
      .mockReset()
      .mockImplementation(async (settings) => ({ ...CONFIG, version: 2, settings }));
    await TestBed.configureTestingModule({
      imports: [SettingsPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: DevicesApi, useValue: api },
        { provide: CatalogApi, useValue: catalog },
        { provide: VoiceControlService, useValue: voice },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(SettingsPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  function choose(el: HTMLElement, selector: string, value: string) {
    const control = el.querySelector<HTMLSelectElement | HTMLInputElement>(selector)!;
    control.value = value;
    control.dispatchEvent(new Event('change'));
  }

  it('shows the saved settings with their version', async () => {
    const { el } = await setup();

    expect(el.querySelector('h1')!.textContent).toContain('Налаштування пристрою');
    expect(el.textContent).toContain('Версія 1');
    expect(el.querySelector<HTMLSelectElement>('select[name=language]')!.value).toBe('uk');
    expect(el.querySelector<HTMLInputElement>('input[name=volume]')!.value).toBe('80');
    expect(
      el.querySelector<HTMLInputElement>('input[name=uncertainty][value=words]')!.checked,
    ).toBe(true);
  });

  it('offers every class of the published models once by its name, small numbers first', async () => {
    const { el } = await setup();

    const boxes = [...el.querySelectorAll<HTMLInputElement>('input[name=activeClass]')];
    expect(boxes.map((b) => b.value)).toEqual(['uah-20', 'uah-100', 'keys', 'uah-500']);
    expect(boxes.map((b) => b.parentElement!.textContent!.trim())).toEqual([
      '20 гривень',
      '100 гривень',
      'Ключі',
      'uah-500',
    ]);
    expect(boxes.every((b) => !b.checked)).toBe(true);
  });

  it('saves what the user changed', async () => {
    const { fixture, el } = await setup();

    choose(el, 'select[name=language]', 'en');
    choose(el, 'input[name=volume]', '50');
    el.querySelector<HTMLInputElement>('input[name=direction][value=clock]')!.click();
    el.querySelector<HTMLInputElement>('input[name=activeClass][value=keys]')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('button.save')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.saveConfig).toHaveBeenCalledWith({
      ...SETTINGS,
      language: 'en',
      voice: 'en_US-lessac-medium',
      volume: 50,
      direction: 'clock',
      activeClasses: ['keys'],
    });
    expect(el.querySelector('[role=status]')!.textContent).toContain('Збережено. Версія 2');
  });

  it('does not save a joystick where two actions share a gesture', async () => {
    const { fixture, el } = await setup();

    choose(el, 'select[name=joystick-repeat]', 'up');
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('button.save')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.saveConfig).not.toHaveBeenCalled();
    expect(el.querySelector('[role=alert]')!.textContent).toContain('однаковий рух');
    expect(el.querySelector('select[name=joystick-repeat]')!.getAttribute('aria-invalid')).toBe(
      'true',
    );
  });

  it('shows the reason when the service refuses', async () => {
    const { fixture, el } = await setup();
    api.saveConfig.mockRejectedValue(
      new HttpErrorResponse({ status: 400, error: { code: 'InvalidVolume' } }),
    );

    el.querySelector<HTMLButtonElement>('button.save')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.querySelector('[role=alert]')!.textContent).toContain('Гучність');
  });

  it('answers next to the save button, not at the top of a long page', async () => {
    const { fixture, el } = await setup();
    const save = el.querySelector<HTMLButtonElement>('button.save')!;

    save.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(save.parentElement!.querySelector('[role=status]')!.textContent).toContain('Збережено');

    choose(el, 'select[name=joystick-repeat]', 'up');
    save.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(save.parentElement!.querySelector('[role=alert]')!.textContent).toContain('рух');

    // The complaint goes away with the mistake.
    choose(el, 'select[name=joystick-repeat]', 'hold-right');
    fixture.detectChanges();
    expect(el.querySelector('[role=alert]')).toBeNull();
  });

  it('changes and saves settings by voice', async () => {
    const { fixture, el } = await setup();

    expect(handler!('гучність 60')).toBe('Гучність: 60%. Скажіть «зберегти», щоб записати.');
    fixture.detectChanges();
    expect(el.querySelector<HTMLInputElement>('input[name=volume]')!.value).toBe('60');

    expect(handler!('зберегти')).toBe('Зберігаю…');
    await fixture.whenStable();
    expect(api.saveConfig).toHaveBeenCalledWith({ ...SETTINGS, volume: 60 });

    expect(handler!('прочитай налаштування')).toContain('гучність 60%');
    expect(handler!('мій профіль')).toBeNull();
  });

  it('stops listening for its phrases when closed', async () => {
    const { fixture } = await setup();

    fixture.destroy();

    expect(removed).toHaveBeenCalled();
  });

  it('leads to the other modes of the site and says nothing about training', async () => {
    const { el } = await setup();

    expect(el.querySelector('a.mode')!.getAttribute('href')).toBe('/settings/mode');
    expect(el.querySelector('a[href="/settings/training"]')).toBeNull();
  });

  it('knows about changes that are not saved yet', async () => {
    const { fixture, el } = await setup();
    const page = fixture.componentInstance;
    const closing = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(page.hasUnsaved()).toBe(false);
    expect(closing()).toBe(false);

    handler!('гучність 60');
    expect(page.hasUnsaved()).toBe(true);
    expect(closing()).toBe(true);

    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await vi.waitFor(() => expect(page.hasUnsaved()).toBe(false));
  });
});
