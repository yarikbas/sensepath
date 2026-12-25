import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { DevicesPage } from './devices.page';
import { DevicesApi } from '../../core/devices/devices-api';
import { Confirm } from '../../core/ui/confirm';
import { DEVICE } from '../../../testing/devices';
import { translocoTesting } from '../../../testing/i18n';
import { openPart } from '../../../testing/steps';

describe('DevicesPage', () => {
  const api = { devices: vi.fn(), deliveries: vi.fn(), pairingCode: vi.fn(), revoke: vi.fn() };
  const confirm = { ask: vi.fn() };

  async function setup() {
    api.devices
      .mockReset()
      .mockResolvedValue([DEVICE, { ...DEVICE, id: 'dev2', name: 'Старий', revoked: true }]);
    api.deliveries.mockReset().mockResolvedValue([
      {
        deviceId: 'dev1',
        packageId: 'p1',
        kind: 'Installed',
        detail: null,
        at: '2026-12-10T10:05:00Z',
      },
    ]);
    api.pairingCode
      .mockReset()
      .mockResolvedValue({ code: '482913', expiresAt: '2026-12-10T10:10:00Z' });
    api.revoke.mockReset().mockResolvedValue(undefined);
    confirm.ask.mockReset().mockResolvedValue(true);
    await TestBed.configureTestingModule({
      imports: [DevicesPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: DevicesApi, useValue: api },
        { provide: Confirm, useValue: confirm },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(DevicesPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('lists paired devices and what they installed', async () => {
    const { el } = await setup();

    const rows = el.querySelectorAll('ul.devices > li');
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('Окуляри');
    expect(rows[1].textContent).toContain('Від’єднано');
    expect(rows[1].querySelector('button.revoke')).toBeNull();
    expect(el.querySelector('ul.deliveries')!.textContent).toContain('Встановлено');
  });

  it('shows a pairing code with digits spoken one by one', async () => {
    const { fixture, el } = await setup();

    el.querySelector<HTMLButtonElement>('button.pair')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    const code = el.querySelector('.code')!;
    expect(code.textContent!.replace(/\s/g, '')).toBe('482913');
    expect(code.getAttribute('aria-label')).toBe('4 8 2 9 1 3');
    expect(el.querySelector('[role=status]')!.textContent).toContain('Код для пристрою');
  });

  it('disconnects a device after a question and keeps the place on the page', async () => {
    const { fixture, el } = await setup();
    document.body.append(el);
    await openPart(fixture, 'list');
    api.devices.mockResolvedValue([{ ...DEVICE, revoked: true }]);

    el.querySelector<HTMLButtonElement>('button.revoke')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(confirm.ask.mock.calls[0][0].params).toEqual({ name: 'Окуляри' });
    expect(api.revoke).toHaveBeenCalledWith('dev1');
    expect(el.querySelector('.revoked-now')!.textContent).toContain('Окуляри від’єднано');
    expect(document.activeElement).toBe(el.querySelector('#list-heading'));
    el.remove();
    expect(el.querySelector('ul.devices > li')!.textContent).toContain('Від’єднано');
  });

  it('leaves the device alone when the person says no', async () => {
    const { fixture, el } = await setup();
    confirm.ask.mockResolvedValue(false);
    el.querySelector<HTMLButtonElement>('button.revoke')!.click();
    await fixture.whenStable();
    expect(api.revoke).not.toHaveBeenCalled();
  });

  it('explains what to do when nothing is paired yet', async () => {
    api.devices.mockResolvedValue([]);
    await TestBed.configureTestingModule({
      imports: [DevicesPage, translocoTesting()],
      providers: [
        provideRouter([]),
        {
          provide: DevicesApi,
          useValue: { ...api, devices: async () => [], deliveries: async () => [] },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(DevicesPage);
    await fixture.whenStable();
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Пристроїв ще немає');
  });
});
