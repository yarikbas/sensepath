import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { TicketPage } from './ticket.page';
import { Role } from '../../core/auth/auth.models';
import { News } from '../../core/news/news.service';
import { SupportApi } from '../../core/support/support-api';
import { AuthService } from '../../core/auth/auth.service';
import { TICKET } from '../../../testing/support';
import { SupportTicket } from '../../core/support/support.models';
import { fakeAuth } from '../../../testing/auth';
import { openPart, sendForm } from '../../../testing/steps';
import { translocoTesting } from '../../../testing/i18n';

describe('TicketPage', () => {
  const api = { get: vi.fn(), reply: vi.fn(), close: vi.fn() };
  const news = { read: vi.fn() };

  async function setup(ticket: SupportTicket | HttpErrorResponse = TICKET, mode: Role = 'helper') {
    Object.values(api).forEach((f) => f.mockReset());
    news.read.mockReset();
    if (ticket instanceof HttpErrorResponse) {
      api.get.mockRejectedValue(ticket);
    } else {
      api.get.mockResolvedValue(ticket);
    }
    await TestBed.configureTestingModule({
      imports: [TicketPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: SupportApi, useValue: api },
        { provide: AuthService, useValue: fakeAuth(mode) },
        { provide: News, useValue: news },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(TicketPage);
    fixture.componentRef.setInput('id', 't1');
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('shows the conversation, who wrote each message and the state', async () => {
    const { el } = await setup();
    expect(el.querySelector('h1')?.textContent).toContain('Пристрій мовчить');
    expect(el.querySelector('.status')?.textContent).toContain('Є відповідь');
    const messages = el.querySelectorAll('ol.messages li');
    expect(messages.length).toBe(2);
    expect(messages[0].textContent).toContain('Ви');
    expect(messages[1].textContent).toContain('Підтримка');
    expect(messages[1].textContent).toContain('Перезапустіть');
  });

  it('sends a reply and shows the updated conversation', async () => {
    const { fixture, el } = await setup();
    const updated = {
      ...TICKET,
      status: 'open' as const,
      messages: [...TICKET.messages, { ...TICKET.messages[0], id: 'm3', text: 'Не допомогло.' }],
    };
    api.reply.mockResolvedValue(updated);

    const text = el.querySelector<HTMLTextAreaElement>('#reply')!;
    text.value = 'Не допомогло.';
    text.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    el.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.reply).toHaveBeenCalledWith('t1', 'Не допомогло.');
    expect(el.querySelectorAll('ol.messages li').length).toBe(3);
    expect(el.querySelector<HTMLTextAreaElement>('#reply')!.value).toBe('');
  });

  it('lets a person with a device hear the conversation first and answer on its own screen', async () => {
    const { fixture, el } = await setup(TICKET, 'user');
    const isShown = (selector: string) => !el.querySelector(selector)?.closest('[hidden]');
    expect([isShown('.messages'), isShown('#reply'), isShown('button.close')]).toEqual([
      true,
      false,
      true,
    ]);
    await openPart(fixture, 'reply');
    expect([isShown('.messages'), isShown('#reply')]).toEqual([false, true]);
    expect(el.querySelector('button.close')).toBeNull();

    api.reply.mockResolvedValue(TICKET);
    const text = el.querySelector<HTMLTextAreaElement>('#reply')!;
    text.value = 'Не допомогло.';
    text.dispatchEvent(new Event('input'));
    await sendForm(fixture);
    expect(isShown('.messages')).toBe(true);
  });

  it('closes the ticket', async () => {
    const { fixture, el } = await setup();
    api.close.mockResolvedValue({ ...TICKET, status: 'closed', closedAt: '2026-12-10T12:00:00Z' });

    el.querySelector<HTMLButtonElement>('button.close')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.close).toHaveBeenCalledWith('t1');
    expect(el.querySelector('.status')?.textContent).toContain('Закрито');
    expect(el.querySelector('button.close')).toBeNull();
  });

  it('lets the owner write again on a closed ticket, but not staff', async () => {
    const closed = { ...TICKET, status: 'closed' as const };
    let { el } = await setup(closed);
    expect(el.querySelector('#reply')).not.toBeNull();
    expect(el.querySelector('.hint')?.textContent).toContain('відкриє його знову');

    TestBed.resetTestingModule();
    ({ el } = await setup(
      { ...closed, messages: closed.messages.map((m) => ({ ...m, mine: false })) },
      'support',
    ));
    expect(el.querySelector('#reply')).toBeNull();
  });

  it('counts the answer as read by the owner, not by staff', async () => {
    await setup();
    expect(news.read).toHaveBeenCalledWith('t1', TICKET.updatedAt);

    TestBed.resetTestingModule();
    const [first, ...rest] = TICKET.messages;
    await setup({ ...TICKET, messages: [{ ...first, mine: false }, ...rest] }, 'support');
    expect(news.read).not.toHaveBeenCalled();
  });

  it('continues from the state of the ticket after closing it', async () => {
    const { fixture, el } = await setup();
    document.body.append(el);
    api.close.mockResolvedValue({ ...TICKET, status: 'closed' });
    el.querySelector<HTMLButtonElement>('button.close')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('button.close')).toBeNull();
    expect(document.activeElement?.textContent).toContain('Закрито');
    el.remove();
  });

  it('says when the ticket does not exist', async () => {
    const { el } = await setup(new HttpErrorResponse({ status: 404 }));
    expect(el.querySelector('[role=alert]')?.textContent).toContain('не знайдено');
  });
});
