import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
import { Role } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { SupportPage } from './support.page';
import { Assistant } from '../../core/assistant/assistant';
import { SupportApi } from '../../core/support/support-api';
import { SUMMARY, TICKET } from '../../../testing/support';
import { fakeAuth } from '../../../testing/auth';
import { openPart, sendForm } from '../../../testing/steps';
import { translocoTesting } from '../../../testing/i18n';

describe('SupportPage', () => {
  const api = { mine: vi.fn(), open: vi.fn() };
  const assistant = { open: vi.fn() };

  async function setup(mine = [SUMMARY], mode: Role = 'helper') {
    Object.values(api).forEach((f) => f.mockReset());
    api.mine.mockResolvedValue(mine);
    await TestBed.configureTestingModule({
      imports: [SupportPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: SupportApi, useValue: api },
        { provide: Assistant, useValue: assistant },
        { provide: AuthService, useValue: fakeAuth(mode) },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(SupportPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  function type(el: HTMLElement, selector: string, value: string) {
    const input = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  it('lists my tickets with their state and a link to each', async () => {
    const { el } = await setup();
    const row = el.querySelector('ul.tickets li')!;
    expect(row.textContent).toContain('Пристрій мовчить');
    expect(row.textContent).toContain('Є відповідь');
    expect(row.querySelector('a')?.getAttribute('href')).toBe('/support/t1');
  });

  it('offers the prepared answers before writing', async () => {
    const { el } = await setup();
    el.querySelector<HTMLButtonElement>('button.open-answers')!.click();
    expect(assistant.open).toHaveBeenCalledTimes(1);
  });

  it('says so when there are no tickets yet', async () => {
    const { el } = await setup([]);
    expect(el.querySelector('.empty')?.textContent).toContain('Звернень ще немає');
  });

  it('opens a ticket and goes to its conversation', async () => {
    const { fixture, el } = await setup();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    api.open.mockResolvedValue(TICKET);

    type(el, '#subject', '  Пристрій мовчить ');
    type(el, '#text', 'Після оновлення не говорить.');
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(api.open).toHaveBeenCalledWith({
      subject: 'Пристрій мовчить',
      text: 'Після оновлення не говорить.',
    });
    expect(navigate).toHaveBeenCalledWith(['/support', 't1']);
  });

  it('asks a person with a device for the subject and then for what happened', async () => {
    const { fixture, el } = await setup([], 'user');
    expect([...el.querySelectorAll('.choices a')].map((a) => a.textContent)).toEqual([
      'Нове звернення',
      'Мої звернення',
    ]);
    expect(el.querySelector('button[type=submit]')).toBeNull();
    api.open.mockResolvedValue(TICKET);
    await openPart(fixture, 'new');
    await sendForm(fixture);
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Напишіть тему');

    type(el, '#subject', 'Пристрій мовчить');
    await sendForm(fixture);
    expect(api.open).not.toHaveBeenCalled();
    expect(el.querySelector('h2.question')?.textContent.trim()).toBe('Що сталося');
    type(el, '#text', 'Не чує мене');
    await sendForm(fixture);
    expect(api.open).toHaveBeenCalledWith({ subject: 'Пристрій мовчить', text: 'Не чує мене' });
  });

  it('does not send an empty form and says what is missing', async () => {
    const { fixture, el } = await setup();
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.open).not.toHaveBeenCalled();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Напишіть тему');
  });

  it('shows the service error', async () => {
    const { fixture, el } = await setup();
    api.open.mockRejectedValue(
      new HttpErrorResponse({ status: 400, error: { code: 'InvalidText' } }),
    );
    type(el, '#subject', 'S');
    type(el, '#text', 'T');
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(el.querySelector('[role=alert]')?.textContent).toContain('Повідомлення');
  });
});
