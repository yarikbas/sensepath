import { TestBed } from '@angular/core/testing';
import { Clipboard } from '@angular/cdk/clipboard';
import { HttpErrorResponse } from '@angular/common/http';
import { COMPUTERS_POLL_MS, SITE_ORIGIN, TrainingPlacePage } from './training-place.page';
import { AuthService } from '../../core/auth/auth.service';
import { TrainingApi } from '../../core/training/training-api';
import { Computer, TrainingPlace } from '../../core/training/training.models';
import { LAPTOP } from '../../../testing/training';
import { Confirm } from '../../core/ui/confirm';
import { translocoTesting } from '../../../testing/i18n';

describe('TrainingPlacePage', () => {
  const api = {
    place: vi.fn(),
    choosePlace: vi.fn(),
    computers: vi.fn(),
    connectComputer: vi.fn(),
    disconnectComputer: vi.fn(),
  };
  const clipboard = { copy: vi.fn() };
  const confirm = { ask: vi.fn() };

  async function setup(
    options: {
      place?: TrainingPlace;
      computers?: Computer[];
      admin?: boolean;
      origin?: string;
      pollMs?: number;
    } = {},
  ) {
    api.place.mockReset().mockResolvedValue(options.place ?? 'RemoteServer');
    api.choosePlace.mockReset().mockResolvedValue(undefined);
    api.computers.mockReset().mockResolvedValue(options.computers ?? []);
    api.connectComputer
      .mockReset()
      .mockImplementation(async (name: string, place: TrainingPlace) => ({
        id: 'c1',
        name,
        place,
        key: 'secret1',
      }));
    api.disconnectComputer.mockReset().mockResolvedValue(undefined);
    confirm.ask.mockReset().mockResolvedValue(true);
    clipboard.copy.mockReset().mockReturnValue(true);
    await TestBed.configureTestingModule({
      imports: [TrainingPlacePage, translocoTesting()],
      providers: [
        { provide: TrainingApi, useValue: api },
        { provide: AuthService, useValue: { hasAnyRole: () => options.admin ?? false } },
        { provide: Confirm, useValue: confirm },
        { provide: Clipboard, useValue: clipboard },
        { provide: SITE_ORIGIN, useValue: options.origin ?? 'https://site.example' },
        { provide: COMPUTERS_POLL_MS, useValue: options.pollMs ?? 60_000 },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(TrainingPlacePage);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    return { fixture, el, settle };
  }

  const radio = (el: HTMLElement, value: TrainingPlace) =>
    el.querySelector<HTMLInputElement>(`input[name=place][value=${value}]`)!;

  function pick(input: HTMLInputElement) {
    input.checked = true;
    input.dispatchEvent(new Event('change'));
  }

  function connect(el: HTMLElement, name: string) {
    const input = el.querySelector<HTMLInputElement>('input[name=computerName]')!;
    input.value = name;
    input.dispatchEvent(new Event('input'));
    el.querySelector('form.connect')!.dispatchEvent(new Event('submit'));
  }

  it('shows the saved place and saves another one at once', async () => {
    const { el, settle } = await setup({ computers: [LAPTOP] });
    expect(radio(el, 'RemoteServer').checked).toBe(true);

    pick(radio(el, 'OwnComputer'));
    await settle();

    expect(api.choosePlace).toHaveBeenCalledWith('OwnComputer');
    expect(el.querySelector('[role=status]')!.textContent).toContain('Збережено');
    expect(el.querySelector('.offline')).toBeNull();
  });

  it('returns to the saved place when saving fails', async () => {
    const { el, settle } = await setup();
    api.choosePlace.mockRejectedValue(new HttpErrorResponse({ status: 0 }));

    pick(radio(el, 'OwnComputer'));
    await settle();

    expect(radio(el, 'RemoteServer').checked).toBe(true);
    expect(radio(el, 'OwnComputer').checked).toBe(false);
    expect(el.querySelector('[role=alert]')).not.toBeNull();
  });

  it('warns that trainings will wait while the own computer is not running', async () => {
    const { el } = await setup({
      place: 'OwnComputer',
      computers: [{ ...LAPTOP, online: false }],
    });

    expect(el.querySelector('.offline')!.textContent).toContain('чекатиме');
    expect(el.querySelector('.computers li')!.textContent).toContain('Не на зв’язку');
  });

  it('connects a computer and shows its command once, ready to copy', async () => {
    const { el, settle } = await setup();

    connect(el, 'Ноутбук');
    await settle();

    expect(api.connectComputer).toHaveBeenCalledWith('Ноутбук', 'OwnComputer');
    const commands = [...el.querySelectorAll('.command code')].map((c) => c.textContent!.trim());
    expect(commands).toEqual([
      'powershell -ExecutionPolicy Bypass -File service\\ml-worker\\connect.ps1 -Site https://site.example -Key secret1',
      'service/ml-worker/connect.sh https://site.example secret1',
    ]);
    expect(api.computers).toHaveBeenCalledTimes(2);
    expect(el.querySelector('[role=status]')!.textContent).toContain('Комп’ютер додано');

    el.querySelector<HTMLButtonElement>('.command button')!.click();
    await settle();
    expect(clipboard.copy).toHaveBeenCalledWith(commands[0]);
    const copied = [...el.querySelectorAll('.command [role=status]')].map((c) => c.textContent);
    expect(copied[0]).toContain('Скопійовано');
    expect(copied[1]!.trim()).toBe('');
  });

  it('shows the key also when only the list could not be refreshed', async () => {
    const { el, settle } = await setup({ computers: [LAPTOP] });
    api.computers.mockRejectedValue(new HttpErrorResponse({ status: 503 }));
    connect(el, 'Ноутбук');
    await settle();
    expect(el.querySelector('[role=alert]')).toBeNull();
    expect(el.querySelectorAll('.command code').length).toBe(2);
    expect(el.querySelectorAll('.computers li').length).toBe(1);
  });

  it('takes a disconnected computer away also when the list could not be refreshed', async () => {
    const { el, settle } = await setup({ computers: [LAPTOP] });
    api.computers.mockRejectedValue(new HttpErrorResponse({ status: 503 }));
    el.querySelector<HTMLButtonElement>('.computers li button')!.click();
    await settle();
    await settle();
    expect(api.disconnectComputer).toHaveBeenCalledWith(LAPTOP.id);
    expect(el.querySelector('[role=alert]')).toBeNull();
    expect(el.querySelector('.computers li')).toBeNull();
  });

  it('lets only an admin connect a server for everyone', async () => {
    const user = await setup();
    expect(user.el.querySelector('input[name=server]')).toBeNull();
    TestBed.resetTestingModule();

    const { el, settle } = await setup({ admin: true });
    const server = el.querySelector<HTMLInputElement>('input[name=server]')!;
    server.checked = true;
    server.dispatchEvent(new Event('change'));
    connect(el, 'ПК');
    await settle();

    expect(api.connectComputer).toHaveBeenCalledWith('ПК', 'RemoteServer');
  });

  it('asks for the name next to its field, before the server is asked', async () => {
    const { el, settle } = await setup();
    connect(el, ' ');
    await settle();
    expect(api.connectComputer).not.toHaveBeenCalled();
    expect(el.querySelector('form #computer-name-error')!.textContent).toContain('Введіть назву');
    expect(document.activeElement).toBe(el.querySelector('input[name=computerName]'));
  });

  it('explains a refused name', async () => {
    const { el, settle } = await setup();
    api.connectComputer.mockRejectedValue(
      new HttpErrorResponse({ status: 400, error: { code: 'InvalidComputerName' } }),
    );

    connect(el, 'ПК');
    await settle();

    expect(el.querySelector('[role=alert]')!.textContent).toContain('назву');
    expect(el.querySelector('.command')).toBeNull();
  });

  it('warns when the address works only on this computer or is not encrypted', async () => {
    const local = await setup({ origin: 'http://localhost:8080' });
    connect(local.el, 'Ноутбук');
    await local.settle();
    expect(local.el.querySelector('.address')!.textContent).toContain('лише на цьому комп’ютері');
    TestBed.resetTestingModule();

    const plain = await setup({ origin: 'http://192.168.0.5:8080' });
    connect(plain.el, 'Ноутбук');
    await plain.settle();
    expect(plain.el.querySelector('.address')!.textContent).toContain('https');
    TestBed.resetTestingModule();

    const secure = await setup();
    connect(secure.el, 'Ноутбук');
    await secure.settle();
    expect(secure.el.querySelector('.address')).toBeNull();
  });

  it('disconnects a computer and forgets its command', async () => {
    const { el, settle } = await setup();
    api.computers.mockResolvedValue([LAPTOP]);
    connect(el, 'Ноутбук');
    await settle();
    expect(el.querySelector('.command')).not.toBeNull();

    api.computers.mockResolvedValue([]);
    el.querySelector<HTMLButtonElement>('button.disconnect')!.click();
    await settle();

    expect(api.disconnectComputer).toHaveBeenCalledWith('c1');
    expect(el.querySelector('.computers')).toBeNull();
    expect(el.querySelector('.command')).toBeNull();
  });

  it('keeps a computer when the second question is answered with no', async () => {
    const { el, settle } = await setup({ computers: [LAPTOP] });
    confirm.ask.mockResolvedValue(false);

    el.querySelector<HTMLButtonElement>('button.disconnect')!.click();
    await settle();

    expect(confirm.ask).toHaveBeenCalledWith(
      expect.objectContaining({ params: { name: LAPTOP.name } }),
    );
    expect(api.disconnectComputer).not.toHaveBeenCalled();
  });

  it('notices by itself when a computer comes online and stops asking when closed', async () => {
    const { fixture, el } = await setup({ computers: [{ ...LAPTOP, online: false }], pollMs: 10 });
    api.computers.mockResolvedValue([LAPTOP]);

    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelector('.computers li')!.textContent).toContain('На зв’язку');
    });
    fixture.destroy();
    const asked = api.computers.mock.calls.length;
    await new Promise((r) => setTimeout(r, 50));

    expect(api.computers.mock.calls.length).toBe(asked);
  });
});
