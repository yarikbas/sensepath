import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { SettingsPage } from './settings.page';
import { BillingApi } from '../../core/billing/billing-api';
import { DevicesApi } from '../../core/devices/devices-api';
import { PageVoiceHandler, VoiceControlService } from '../../core/voice/voice-control.service';
import { CONFIG, CONFIGURATION, PACKAGE, SETTINGS } from '../../../testing/devices';
import { translocoTesting } from '../../../testing/i18n';
import { later } from '../../../testing/later';

describe('SettingsPage', () => {
  const api = {
    config: vi.fn(),
    saveConfig: vi.fn(),
    packages: vi.fn(),
    configurations: vi.fn(),
    loadConfiguration: vi.fn(),
  };
  const loaded = { ...PACKAGE, configurationId: 'c1', configurationRevision: 2 };
  let handler: PageVoiceHandler | null;
  const removed = vi.fn();
  const voice = {
    setPageHandler: (h: PageVoiceHandler) => {
      handler = h;
      return removed;
    },
  };

  async function setup(settings = SETTINGS) {
    handler = null;
    removed.mockReset();
    api.config.mockReset().mockResolvedValue({ ...CONFIG, settings });
    api.saveConfig
      .mockReset()
      .mockImplementation(async (settings) => ({ ...CONFIG, version: 2, settings }));
    api.packages.mockReset().mockResolvedValue([loaded]);
    api.configurations.mockReset().mockResolvedValue([CONFIGURATION]);
    api.loadConfiguration.mockReset().mockResolvedValue(loaded);
    await TestBed.configureTestingModule({
      imports: [SettingsPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: DevicesApi, useValue: api },
        { provide: BillingApi, useValue: { account: async () => ({ status: 'active' }) } },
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

  /** The actions of the joystick are shown a few at a time. */
  async function lastActions(fixture: ComponentFixture<unknown>) {
    for (let i = 0; i < 2; i++) {
      fixture.nativeElement.querySelector('.more').click();
      await fixture.whenStable();
    }
  }

  it('shows the saved settings', async () => {
    const { el } = await setup();

    expect(el.querySelector('h1')!.textContent).toContain('Голос і керування');
    expect(el.querySelector<HTMLSelectElement>('select[name=language]')!.value).toBe('uk');
    expect(el.querySelector<HTMLInputElement>('input[name=volume]')!.value).toBe('80');
    expect(
      el.querySelector<HTMLInputElement>('input[name=uncertainty][value=words]')!.checked,
    ).toBe(true);
  });

  it('shows the volume the device really speaks with when an older one was lower', async () => {
    const { fixture, el } = await setup({ ...SETTINGS, volume: 0 });

    expect(el.querySelector<HTMLInputElement>('input[name=volume]')!.value).toBe('20');
    expect(fixture.componentInstance.hasUnsaved()).toBe(false);
  });

  it('keeps the pressed button on the page until the device has got the changes', async () => {
    const { fixture, el } = await setup();
    choose(el, 'input[name=volume]', '50');
    const sending = later<unknown[]>();
    api.packages.mockReturnValue(sending.promise);

    el.querySelector<HTMLButtonElement>('.save')!.click();
    await vi.waitFor(() => expect(api.packages).toHaveBeenCalled());
    fixture.detectChanges();
    expect(el.querySelector<HTMLElement>('.save-row')!.hidden).toBe(false);
    sending.resolve([]);
  });

  it('saves what the user changed', async () => {
    const { fixture, el } = await setup();

    choose(el, 'select[name=language]', 'en');
    choose(el, 'input[name=volume]', '50');
    el.querySelector<HTMLInputElement>('input[name=direction][value=clock]')!.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('button.save')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.saveConfig).toHaveBeenCalledWith(
      {
        ...SETTINGS,
        language: 'en',
        voice: 'en_US-lessac-medium',
        volume: 50,
        direction: 'clock',
      },
      CONFIG.version,
    );
  });

  it('keeps what was saved in another window and adds its own changes', async () => {
    const { fixture, el } = await setup();
    const elsewhere = { ...SETTINGS, speechRate: 1.5, volume: 30 };
    api.saveConfig.mockRejectedValueOnce(
      new HttpErrorResponse({ status: 409, error: { code: 'ConfigChanged' } }),
    );
    api.config.mockResolvedValue({ ...CONFIG, version: 7, settings: elsewhere });
    choose(el, 'input[name=volume]', '50');
    fixture.detectChanges();

    el.querySelector<HTMLButtonElement>('button.save')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.saveConfig).toHaveBeenLastCalledWith({ ...elsewhere, volume: 50 }, 7);
    expect(el.querySelector<HTMLInputElement>('input[name=speechRate]')!.value).toBe('1.5');
    expect(el.querySelector('[role=alert]')).toBeNull();
  });

  it('takes only its own changes along when the other window saves twice', async () => {
    const { fixture, el } = await setup();
    const changed = () => new HttpErrorResponse({ status: 409, error: { code: 'ConfigChanged' } });
    api.saveConfig.mockRejectedValueOnce(changed()).mockRejectedValueOnce(changed());
    for (const [version, speechRate] of [
      [7, 1.5],
      [8, 2],
    ]) {
      api.config.mockResolvedValueOnce({
        ...CONFIG,
        version,
        settings: { ...SETTINGS, speechRate },
      });
    }
    choose(el, 'input[name=volume]', '50');
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('button.save')!.click();
    await fixture.whenStable();

    const expected = { ...SETTINGS, speechRate: 2, volume: 50 };
    expect(api.saveConfig).toHaveBeenLastCalledWith(expected, 8);
  });

  async function saved(el: HTMLElement, fixture: ComponentFixture<unknown>) {
    choose(el, 'input[name=volume]', '50');
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('button.save')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    return el.querySelector('[role=status]')!.textContent;
  }

  it('sends the changes to the device by itself', async () => {
    const { fixture, el } = await setup();

    expect(await saved(el, fixture)).toContain('Пристрій отримає зміни, щойно');
    expect(api.loadConfiguration).toHaveBeenCalledWith('c1');
    expect(el.querySelector('a.update')).toBeNull();
  });

  it('does not send changes of the configuration that the person has not asked to load', async () => {
    const { fixture, el } = await setup();
    api.configurations.mockResolvedValue([{ ...CONFIGURATION, revision: 3 }]);

    expect(await saved(el, fixture)).toContain('завантажте на нього конфігурацію');
    expect(api.loadConfiguration).not.toHaveBeenCalled();
    expect(el.querySelector('a.update')!.getAttribute('href')).toBe('/device');
  });

  it('tells that the device has nothing yet when it could not be sent', async () => {
    const { fixture, el } = await setup();
    api.packages.mockResolvedValue([]);
    expect(await saved(el, fixture)).toContain('завантажте на нього конфігурацію');
    api.packages.mockResolvedValue([loaded]);
    api.loadConfiguration.mockRejectedValue(new Error('down'));
    choose(el, 'input[name=volume]', '60');
    expect(await saved(el, fixture)).toContain('завантажте на нього конфігурацію');
  });

  it('does not save a joystick where two actions share a gesture', async () => {
    const { fixture, el } = await setup();
    await lastActions(fixture);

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
    api.packages.mockResolvedValue([]);
    const save = el.querySelector<HTMLButtonElement>('button.save')!;
    await lastActions(fixture);

    save.click();
    await fixture.whenStable();
    fixture.detectChanges();
    const status = save.parentElement!.querySelector('[role=status]')!;
    expect(status.textContent).toContain('Збережено');
    // The next Tab leads to what the words advise.
    expect(save.nextElementSibling).toBe(status);
    expect(status.nextElementSibling?.classList).toContain('update');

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

  it('keeps what was changed while the settings were being saved', async () => {
    const { fixture, el } = await setup();
    choose(el, 'input[name=volume]', '50');
    const saving = later<void>();
    api.saveConfig.mockImplementation(async (settings) => {
      await saving.promise;
      return { ...CONFIG, version: 2, settings };
    });

    el.querySelector<HTMLButtonElement>('button.save')!.click();
    handler!('гучність 70');
    saving.resolve();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.querySelector<HTMLInputElement>('input[name=volume]')!.value).toBe('70');
    expect(fixture.componentInstance.hasUnsaved()).toBe(true);
  });

  it('changes and saves settings by voice', async () => {
    const { fixture, el } = await setup();

    expect(handler!('гучність 60')).toBe('Гучність: 60%. Скажіть «зберегти», щоб записати.');
    fixture.detectChanges();
    expect(el.querySelector<HTMLInputElement>('input[name=volume]')!.value).toBe('60');

    expect(handler!('зберегти')).toBe('Зберігаю…');
    await fixture.whenStable();
    expect(api.saveConfig).toHaveBeenCalledWith({ ...SETTINGS, volume: 60 }, CONFIG.version);

    expect(handler!('прочитай налаштування')).toContain('гучність 60%');
    expect(handler!('мій профіль')).toBeNull();
  });

  it('does not say it is saving when it cannot', async () => {
    const { fixture } = await setup();
    const saving = later<void>();
    api.saveConfig.mockImplementation(async (settings) => {
      await saving.promise;
      return { ...CONFIG, version: 2, settings };
    });

    handler!('гучність 60');
    expect(handler!('зберегти')).toBe('Зберігаю…');
    handler!('гучність 70');
    expect(handler!('зберегти')).toContain('ще триває');
    saving.resolve();
    await fixture.whenStable();

    (fixture.componentInstance as unknown as { patch(c: object): void }).patch({
      joystick: { ...SETTINGS.joystick, repeat: 'up' },
    });
    api.saveConfig.mockClear();
    expect(handler!('зберегти')).toContain('однаковий рух');
    expect(api.saveConfig).not.toHaveBeenCalled();
  });

  it('stops listening for its phrases when closed', async () => {
    const { fixture } = await setup();

    fixture.destroy();

    expect(removed).toHaveBeenCalled();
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
