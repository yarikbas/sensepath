import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { SettingsPage } from './settings.page';
import { DevicesApi } from '../../core/devices/devices-api';
import { PageVoiceHandler, VoiceControlService } from '../../core/voice/voice-control.service';
import { CONFIG, PUBLISHED, SETTINGS } from '../../../testing/devices';
import { translocoTesting } from '../../../testing/i18n';

describe('SettingsPage', () => {
  const api = { config: vi.fn(), saveConfig: vi.fn(), models: vi.fn() };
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
      .mockResolvedValue([PUBLISHED, { ...PUBLISHED, id: 'm2', labels: ['keys', 'uah-100'] }]);
    api.saveConfig
      .mockReset()
      .mockImplementation(async (settings) => ({ ...CONFIG, version: 2, settings }));
    await TestBed.configureTestingModule({
      imports: [SettingsPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: DevicesApi, useValue: api },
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

  it('offers every class of the published models once, sorted', async () => {
    const { el } = await setup();

    const boxes = [...el.querySelectorAll<HTMLInputElement>('input[name=activeClass]')];
    expect(boxes.map((b) => b.value)).toEqual(['keys', 'uah-100', 'uah-500']);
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

  it('links to the choice of the training computer', async () => {
    const { el } = await setup();

    expect(el.querySelector('a.training-place')!.getAttribute('href')).toBe('/settings/training');
  });
});
