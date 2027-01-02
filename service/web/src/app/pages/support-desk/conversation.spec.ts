import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { fakeAuth } from '../../../testing/auth';
import { AuthService } from '../../core/auth/auth.service';
import { SupportApi } from '../../core/support/support-api';
import { StaffSupportApi } from '../../core/support/staff-support-api';
import { StaffView, SupportTicket } from '../../core/support/support.models';
import { translocoTesting } from '../../../testing/i18n';
import { STAFF_TICKET, TICKET } from '../../../testing/support';
import { Conversation, TICKET_POLL_MS } from './conversation';
import type { Box } from './support-desk.page';

const staffed = (staff: Partial<StaffView>, o: Partial<SupportTicket> = {}): SupportTicket => ({
  ...STAFF_TICKET,
  ...o,
  staff: { ...STAFF_TICKET.staff!, ...staff },
});
const MINE = staffed({ assigneeId: 's1', assigneeName: 'Іра', mine: true });
const ANSWERED = staffed(
  { assigneeId: 's1', mine: true },
  { status: 'answered', messages: [STAFF_TICKET.messages[0], TICKET.messages[1]] },
);

describe('Conversation', () => {
  // A page that is taken away keeps what was written in it.
  beforeEach(() => sessionStorage.clear());

  const staff = {
    take: vi.fn(),
    quickReplies: vi.fn(),
    person: vi.fn(),
    colleagues: vi.fn(),
    handOver: vi.fn(),
    askAdmin: vi.fn(),
    note: vi.fn(),
    markUrgent: vi.fn(),
    addQuestion: vi.fn(),
    recording: vi.fn(),
  };
  const support = { get: vi.fn(), reply: vi.fn(), close: vi.fn() };

  async function setup(ticket: SupportTicket = STAFF_TICKET, box: Box = 'answer', me = 's1') {
    [...Object.values(staff), ...Object.values(support)].forEach((f) =>
      f.mockReset().mockResolvedValue(MINE),
    );
    support.get.mockResolvedValue(ticket);
    support.reply.mockResolvedValue(ANSWERED);
    support.close.mockResolvedValue({ ...ANSWERED, status: 'closed' });
    staff.quickReplies.mockResolvedValue([{ id: 'r1', title: 'Перезапуск', text: 'Вимкніть.' }]);
    staff.colleagues.mockResolvedValue([{ id: 's2', name: 'Марко' }]);
    staff.person.mockResolvedValue({
      devices: [
        {
          name: 'Мої окуляри',
          pairedAt: '2026-12-01T10:00:00Z',
          lastSeenAt: '2026-12-10T10:00:00Z',
          newest: false,
        },
      ],
      configuration: { name: 'Дім', status: 'Ready', requestedAt: '2026-12-09T10:00:00Z' },
    });
    TestBed.configureTestingModule({
      imports: [Conversation, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: StaffSupportApi, useValue: staff },
        { provide: SupportApi, useValue: support },
        {
          provide: AuthService,
          useValue: { ...fakeAuth('support'), user: signal({ id: me, displayName: 'Марія' }) },
        },
      ],
    });
    const fixture = TestBed.createComponent(Conversation);
    fixture.componentRef.setInput('id', 't1');
    fixture.componentRef.setInput('box', box);
    const finished = vi.fn();
    fixture.componentInstance.finished.subscribe(finished);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    const settle = async () => {
      for (let i = 0; i < 3; i++) {
        await fixture.whenStable();
        fixture.detectChanges();
      }
    };
    await settle();
    const press = async (selector: string) => {
      el.querySelector<HTMLElement>(selector)!.click();
      await settle();
    };
    const write = (text: string) => {
      const field = el.querySelector<HTMLTextAreaElement>('#reply')!;
      field.value = text;
      field.dispatchEvent(new Event('input'));
    };
    const submit = async (selector: string) => {
      el.querySelector(selector)!.dispatchEvent(new Event('submit'));
      await settle();
    };
    return { el, fixture, settle, press, write, submit, finished };
  }

  it('takes a free ticket when it is opened', async () => {
    const { el } = await setup();
    expect(staff.take).toHaveBeenCalledWith('t1');
    expect(el.querySelector('#reply')).not.toBeNull();
  });

  it('starts at the subject, not at the button under the conversation', async () => {
    const { el } = await setup();
    expect(document.activeElement).toBe(el.querySelector('.talk h2'));
  });

  it('does not let a person of the team answer their own ticket', async () => {
    const { el } = await setup(STAFF_TICKET, 'answer', STAFF_TICKET.ownerId);

    expect(el.querySelector('.notice')!.textContent).toContain('Це ваше звернення');
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('.urgent')).toBeNull();
    expect(staff.take).not.toHaveBeenCalled();
  });

  it('only shows a ticket that somebody else answers', async () => {
    const { el } = await setup(staffed({ assigneeId: 's2', assigneeName: 'Марко' }));
    expect(staff.take).not.toHaveBeenCalled();
    expect(el.querySelector('.notice')?.textContent).toContain('Марко');
    expect(el.querySelector('#reply')).toBeNull();
    expect(el.querySelector('.hand')).toBeNull();
  });

  it('does not take a ticket from the history', async () => {
    await setup(STAFF_TICKET, 'history');
    expect(staff.take).not.toHaveBeenCalled();
  });

  it('says that somebody was faster', async () => {
    const { el, settle } = await setup(MINE);
    support.reply.mockRejectedValue(
      new HttpErrorResponse({ status: 409, error: { code: 'TicketTaken' } }),
    );
    el.querySelector<HTMLTextAreaElement>('#reply')!.value = 'Добрий день';
    el.querySelector('#reply')!.dispatchEvent(new Event('input'));
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await settle();
    expect(el.querySelector('[role=alert]')?.textContent).toContain('вже взяла');
    expect(el.querySelector<HTMLTextAreaElement>('#reply')!.value).toBe('Добрий день');
  });

  it('puts in a ready reply, which can be corrected before it is sent', async () => {
    const { el, write, submit, settle } = await setup(MINE);
    write('Добрий день!');
    const ready = el.querySelector<HTMLSelectElement>('.ready')!;
    ready.value = 'r1';
    ready.dispatchEvent(new Event('change'));
    await settle();
    expect(el.querySelector<HTMLTextAreaElement>('#reply')!.value).toBe(
      'Добрий день!\n\nВимкніть.',
    );
    expect(ready.value).toBe('');
    await submit('form');
    expect(support.reply).toHaveBeenCalledWith('t1', 'Добрий день!\n\nВимкніть.');
    expect(el.querySelector<HTMLTextAreaElement>('#reply')!.value).toBe('');
    expect(el.querySelector('[role=status]')?.textContent).toContain('надіслано');
  });

  it('does not send an empty reply', async () => {
    const { el, submit } = await setup(MINE);
    await submit('form');
    expect(support.reply).not.toHaveBeenCalled();
    expect(el.querySelector('[role=alert]')).not.toBeNull();
  });

  it('sends and closes with one press', async () => {
    const { write, press, settle, finished } = await setup(MINE);
    write('Готово.');
    await settle();
    await press('.send-close');
    expect(support.reply).toHaveBeenCalledWith('t1', 'Готово.');
    expect(support.close).toHaveBeenCalledWith('t1');
    expect(finished).toHaveBeenCalledTimes(1);
  });

  it('gives the ticket to a colleague or back to everybody', async () => {
    const { el, press, submit } = await setup(MINE);
    await press('.hand');
    const to = el.querySelector<HTMLSelectElement>('.extra select')!;
    expect(document.activeElement).toBe(to);
    to.value = 's2';
    await submit('.extra');
    expect(staff.handOver).toHaveBeenLastCalledWith('t1', 's2');
    await press('.hand');
    await submit('.extra');
    expect(staff.handOver).toHaveBeenLastCalledWith('t1', null);
  });

  it('asks an admin about the ticket', async () => {
    const { el, press, submit } = await setup(MINE);
    await press('.ask-admin');
    el.querySelector<HTMLTextAreaElement>('.extra textarea')!.value = 'Чи можна замінити?';
    await submit('.extra');
    expect(staff.askAdmin).toHaveBeenCalledWith('t1', 'Чи можна замінити?');
    expect(el.querySelector('.extra')).toBeNull();
  });

  it('marks a ticket as urgent', async () => {
    const { press } = await setup(MINE);
    await press('.urgent');
    expect(staff.markUrgent).toHaveBeenCalledWith('t1', true);
  });

  it('makes a frequent question of the answer', async () => {
    const { el, press, submit } = await setup(ANSWERED);
    await press('.make-question');
    expect(el.querySelector<HTMLTextAreaElement>('.extra textarea')!.value).toBe(
      'Перезапустіть, будь ласка.',
    );
    el.querySelector<HTMLInputElement>('.extra input')!.value = 'Що робити, коли він мовчить?';
    await submit('.extra');
    expect(staff.addQuestion).toHaveBeenCalledWith({
      language: 'uk',
      question: 'Що робити, коли він мовчить?',
      answer: 'Перезапустіть, будь ласка.',
    });
  });

  it('does not save the same question twice', async () => {
    const { el, press, settle } = await setup(ANSWERED);
    let done!: (v: unknown) => void;
    staff.addQuestion.mockReturnValue(new Promise((r) => (done = r)));
    await press('.make-question');
    const form = el.querySelector('.extra')!;
    form.dispatchEvent(new Event('submit'));
    form.dispatchEvent(new Event('submit'));
    done(undefined);
    await settle();
    expect(staff.addQuestion).toHaveBeenCalledTimes(1);
  });

  it('keeps a reply that is not finished while another ticket is open', async () => {
    const { el, fixture, settle, write } = await setup(MINE);
    write('Спробуйте');
    fixture.componentRef.setInput('id', 't2');
    await settle();
    expect(el.querySelector<HTMLTextAreaElement>('#reply')!.value).toBe('');
    fixture.componentRef.setInput('id', 't1');
    await settle();
    expect(el.querySelector<HTMLTextAreaElement>('#reply')!.value).toBe('Спробуйте');
  });

  it('shows a new message at once and does not close the ticket over it', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { el, settle, press } = await setup(MINE);
    const more = {
      ...STAFF_TICKET.messages[0],
      id: 'm9',
      text: 'Уже не працює!',
      fromStaff: false,
    };
    const fresh = { ...MINE, messages: [...MINE.messages, more] };
    support.get.mockResolvedValue(fresh);
    await press('.send-close');
    expect(support.close).not.toHaveBeenCalled();
    expect(el.querySelector('.messages')!.textContent).toContain('Уже не працює!');
    expect(el.querySelector('.said')!.textContent).toContain('нове повідомлення');

    const again = { ...more, id: 'm10', text: 'Ще одне.' };
    support.get.mockResolvedValue({ ...fresh, messages: [...fresh.messages, again] });
    vi.advanceTimersByTime(TICKET_POLL_MS);
    await settle();
    expect(el.querySelector('.messages')!.textContent).toContain('Ще одне.');
    vi.useRealTimers();
  });

  it('lets one listen to what was spoken', async () => {
    const make = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:sound');
    const drop = vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
    const { el, press, fixture } = await setup(MINE);
    staff.recording.mockResolvedValue(new Blob(['x']));
    await press('.listen');
    expect(staff.recording).toHaveBeenCalledWith('t1', 'm1');
    expect(el.querySelector('audio')?.getAttribute('src')).toBe('blob:sound');
    fixture.destroy();
    expect(drop).toHaveBeenCalledWith('blob:sound');
    make.mockRestore();
    drop.mockRestore();
  });

  it('tells about the device, the configuration and the earlier tickets', async () => {
    const { el } = await setup(MINE);
    const person = el.querySelector('.person')!;
    expect(staff.person).toHaveBeenCalledWith('u1');
    expect(person.textContent).toContain('Мої окуляри');
    expect(person.textContent).toContain('Ще не має останньої конфігурації');
    expect(person.textContent).toContain('Дім');
    expect(person.querySelector('a')?.getAttribute('href')).toBe(
      '/support-queue/history?ticket=t0',
    );
  });

  it('answers without the devices service', async () => {
    const { el, fixture, settle } = await setup(MINE);
    staff.person.mockRejectedValue(new Error('down'));
    fixture.componentRef.setInput('id', 't2');
    await settle();
    expect(el.querySelector('.person')?.textContent).toContain('Не вдалося дізнатися');
    expect(el.querySelector('#reply')).not.toBeNull();
  });

  it('lets an admin answer support, or the person', async () => {
    const asked = staffed({ assigneeId: 's2', assigneeName: 'Марко', adminQuestion: 'waiting' });
    const { write, submit, press, settle } = await setup(asked, 'admin');
    write('Замініть.');
    await submit('form');
    expect(staff.note).toHaveBeenCalledWith('t1', 'Замініть.');
    expect(support.reply).not.toHaveBeenCalled();
    write('Ми замінимо пристрій.');
    await settle();
    await press('.send');
    expect(support.reply).toHaveBeenCalledWith('t1', 'Ми замінимо пристрій.');
  });

  describe('when another ticket is opened before the answer has gone', () => {
    const OTHER = { ...MINE, id: 't2', subject: 'Не заряджається' };

    /** "Send and close" is pressed, the server is slow, and the person of the team goes on. */
    async function leave() {
      const t = await setup(MINE);
      support.get.mockImplementation((id: string) => Promise.resolve(id === 't2' ? OTHER : MINE));
      let sent!: (ticket: SupportTicket) => void;
      let failed!: (error: unknown) => void;
      support.reply.mockReturnValue(
        new Promise<SupportTicket>((resolve, reject) => ([sent, failed] = [resolve, reject])),
      );
      t.write('Готово.');
      await t.settle();
      await t.press('.send-close');
      const show = async (id: string) => {
        t.fixture.componentRef.setInput('id', id);
        await t.settle();
      };
      return { ...t, show, sent: () => sent(ANSWERED), failed: () => failed(new Error('down')) };
    }

    const text = (el: HTMLElement) => el.querySelector<HTMLTextAreaElement>('#reply')!.value;

    it('shows the other ticket at once', async () => {
      const { el, show, write, submit } = await leave();
      await show('t2');
      expect(el.querySelector('h2')?.textContent).toContain('Не заряджається');
      write('Зарядіть.');
      await submit('form');
      expect(support.reply).toHaveBeenLastCalledWith('t2', 'Зарядіть.');
    });

    it('closes the ticket that was answered', async () => {
      const { el, show, write, settle, sent, finished } = await leave();
      await show('t2');
      write('Зарядіть.');
      sent();
      await settle();
      expect(support.close.mock.calls).toEqual([['t1']]);
      expect(finished).not.toHaveBeenCalled();
      expect(el.querySelector('h2')?.textContent).toContain('Не заряджається');
      expect(text(el)).toBe('Зарядіть.');
    });

    it('closes it also when the list was opened', async () => {
      const { fixture, sent } = await leave();
      fixture.destroy();
      sent();
      await vi.waitFor(() => expect(support.close.mock.calls).toEqual([['t1']]));
    });

    it('says that the answer has not gone, and keeps its text', async () => {
      const { el, show, settle, failed } = await leave();
      await show('t2');
      failed();
      await settle();
      expect(support.close).not.toHaveBeenCalled();
      expect(el.querySelector('[role=alert]')?.textContent).toContain('«Пристрій мовчить»');
      expect(text(el)).toBe('');
      await show('t1');
      expect(text(el)).toBe('Готово.');
      expect(el.querySelector('[role=alert]')).toBeNull();
    });
  });
});
