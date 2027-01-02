import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { Role } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import type { TextField } from '../../core/dictation/fields';
import { SOUND_RECORDER } from '../../core/dictation/sound-recorder';
import { News } from '../../core/news/news.service';
import { SupportApi } from '../../core/support/support-api';
import { SupportTicket } from '../../core/support/support.models';
import { VoiceControlService } from '../../core/voice/voice-control.service';
import { fakeAuth } from '../../../testing/auth';
import { translocoTesting } from '../../../testing/i18n';
import { openPart } from '../../../testing/steps';
import { TICKET } from '../../../testing/support';
import { Unsent } from '../../core/support/unsent';
import { TICKET_POLL_MS, TicketPage } from './ticket.page';

const [MINE, STAFF] = TICKET.messages;
const CLOSED: SupportTicket = { ...TICKET, status: 'closed', closedAt: '2026-12-10T12:00:00Z' };

describe('TicketPage', () => {
  const api = { get: vi.fn(), reply: vi.fn(), rate: vi.fn(), attach: vi.fn() };
  const news = { read: vi.fn() };
  const recorder = { supported: true, record: vi.fn(), pause: vi.fn(), finish: vi.fn() };
  const dictating = signal<TextField | null>(null);

  async function setup(ticket: SupportTicket | HttpErrorResponse = TICKET, mode: Role = 'user') {
    vi.resetAllMocks();
    dictating.set(null);
    recorder.finish.mockResolvedValue(null);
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
        {
          provide: VoiceControlService,
          useValue: { supported: true, dictating, hears: () => false },
        },
        { provide: SOUND_RECORDER, useValue: recorder },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(TicketPage);
    fixture.componentRef.setInput('id', 't1');
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    return {
      el,
      fixture,
      settle,
      text: (selector: string) => el.querySelector(selector)?.textContent?.trim(),
      isShown: (selector: string) =>
        !!el.querySelector(selector) && !el.querySelector(selector)!.closest('[hidden]'),
      reply: async (words: string) => {
        const field = el.querySelector<HTMLTextAreaElement>('#reply')!;
        field.value = words;
        field.dispatchEvent(new Event('input'));
        el.querySelector('form')!.dispatchEvent(new Event('submit'));
        await settle();
      },
      press: async (selector: string) => {
        el.querySelector<HTMLButtonElement>(selector)!.click();
        await settle();
      },
    };
  }

  it('shows an answer that comes while the page is open', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const before = { status: 'open' as const, updatedAt: MINE.sentAt, messages: [MINE] };
    const { el, settle, text } = await setup({ ...TICKET, ...before });
    api.get.mockResolvedValue(TICKET);
    news.read.mockClear();
    vi.advanceTimersByTime(TICKET_POLL_MS);
    await new Promise((r) => setTimeout(r));
    await settle();
    expect(text('.said')).toBe('Підтримка відповіла.');
    expect(el.querySelector('blockquote')!.textContent).toContain(STAFF.text);
    expect(news.read).toHaveBeenCalledWith('t1', TICKET.updatedAt);
    vi.useRealTimers();
  });

  it('brings a begun reply back after a reload, until it is sent', async () => {
    const { el, reply } = await setup();
    const field = el.querySelector<HTMLTextAreaElement>('#reply')!;
    field.value = 'Ще';
    field.dispatchEvent(new Event('input'));
    const unsent = TestBed.inject(Unsent);
    expect(unsent.of('t1')).toBe('Ще');
    api.reply.mockResolvedValue(TICKET);
    await reply('Ще одне');
    expect(unsent.of('t1')).toBe('');
    unsent.keep('t1', 'Після перерви');
    TestBed.resetTestingModule();
    const again = await setup();
    expect(again.el.querySelector<HTMLTextAreaElement>('#reply')!.value).toBe('Після перерви');
    sessionStorage.clear();
  });

  it('starts with the state and the last answer, all of it', async () => {
    const more = { ...STAFF, id: 'm3', text: 'І перевірте гучність.' };
    const { el, isShown, text } = await setup({ ...TICKET, messages: [MINE, STAFF, more] });
    expect(text('h1')).toBe('Пристрій мовчить');
    expect(text('.state')).toBe('Є відповідь');
    expect(text('.overview h2')).toBe('Відповідь підтримки');
    expect([...el.querySelectorAll('blockquote .text')].map((p) => p.textContent)).toEqual([
      STAFF.text,
      more.text,
    ]);
    expect([isShown('.messages'), isShown('#reply'), isShown('.helped')]).toEqual([
      false,
      false,
      false,
    ]);
    expect([...el.querySelectorAll('.choices a')].map((a) => a.textContent)).toEqual([
      'Відповісти',
      'Уся розмова',
    ]);
    expect(news.read).toHaveBeenCalledWith('t1', TICKET.updatedAt);
  });

  it('reminds what the person wrote while nobody has answered', async () => {
    const own = { ...MINE, id: 'm3', text: 'Не допомогло.' };
    const { text } = await setup({ ...TICKET, status: 'open', messages: [MINE, STAFF, own] });
    expect(text('.overview h2')).toBe('Ви написали');
    expect(text('blockquote .text')).toBe('Не допомогло.');
  });

  it('answers on a screen of its own and tells that it is sent', async () => {
    const { el, fixture, isShown, reply, text } = await setup();
    await openPart(fixture, 'reply');
    expect([isShown('.overview'), isShown('#reply')]).toEqual([false, true]);
    await reply('  ');
    expect(text('[role=alert]')).toContain('Напишіть повідомлення');

    const own = { ...MINE, id: 'm3', text: 'Не допомогло.' };
    api.reply.mockResolvedValue({
      ...TICKET,
      status: 'open',
      messages: [...TICKET.messages, own],
    });
    await reply(' Не допомогло. ');
    expect(api.reply).toHaveBeenCalledWith('t1', 'Не допомогло.');
    expect(isShown('.overview')).toBe(true);
    expect(text('.said')).toBe('Повідомлення надіслано.');
    expect(text('.state')).toBe('Чекає на відповідь');
    expect(el.querySelector<HTMLTextAreaElement>('#reply')!.value).toBe('');
  });

  it('sends the voice with a dictated answer', async () => {
    const { el, reply, settle } = await setup();
    const sound = new Blob(['sound'], { type: 'audio/webm' });
    recorder.finish.mockResolvedValue(sound);
    dictating.set(el.querySelector<HTMLTextAreaElement>('#reply')!);
    await settle();
    dictating.set(null);
    api.reply.mockResolvedValue({
      ...TICKET,
      messages: [...TICKET.messages, { ...MINE, id: 'm3' }],
    });
    await reply('Не допомогло.');
    expect(api.attach).toHaveBeenCalledWith('t1', 'm3', sound);
  });

  it('asks once after the end whether the answer has helped', async () => {
    const { el, isShown, press, text } = await setup(CLOSED);
    document.body.append(el);
    expect(text('.state')).toBe('Завершено');
    expect(text('.helped h2')).toBe('Чи допомогла відповідь?');
    api.rate.mockResolvedValue({ ...CLOSED, helped: false });
    await press('.no');
    expect(api.rate).toHaveBeenCalledWith('t1', false);
    expect(isShown('.helped')).toBe(false);
    expect(text('.said')).toContain('Напишіть, що лишилося');
    expect(document.activeElement).toBe(el.querySelector('.state'));
    el.remove();

    TestBed.resetTestingModule();
    const again = await setup(CLOSED);
    api.rate.mockResolvedValue({ ...CLOSED, helped: true });
    await again.press('.yes');
    expect(again.text('.said')).toContain('Дякуємо');
    TestBed.resetTestingModule();
    expect((await setup({ ...CLOSED, helped: true })).isShown('.helped')).toBe(false);
  });

  it('says that a new message opens a finished request again', async () => {
    const { text } = await setup(CLOSED);
    expect(text('.hint')).toContain('знову відкриє');
  });

  it('shows a helper the whole conversation above the reply', async () => {
    const { el, isShown } = await setup(TICKET, 'helper');
    const messages = [...el.querySelectorAll('ol.messages li')];
    expect(messages.map((m) => m.querySelector('strong')!.textContent)).toEqual([
      'Ви',
      'Підтримка',
    ]);
    expect(isShown('#reply')).toBe(true);
    expect(el.querySelector('blockquote')).toBeNull();
    const form = el.querySelector('form')!;
    expect(messages[0].compareDocumentPosition(form)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('says when there is no such request', async () => {
    const { text } = await setup(new HttpErrorResponse({ status: 404 }));
    expect(text('h1')).toBe('Звернення');
    expect(text('[role=alert]')).toContain('не знайдено');
  });
});
