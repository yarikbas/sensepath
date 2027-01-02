import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
import { Role } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import type { TextField } from '../../core/dictation/fields';
import { SOUND_RECORDER } from '../../core/dictation/sound-recorder';
import { VoiceControlService } from '../../core/voice/voice-control.service';
import { SupportApi } from '../../core/support/support-api';
import { fakeAuth } from '../../../testing/auth';
import { translocoTesting } from '../../../testing/i18n';
import { openPart } from '../../../testing/steps';
import { QUESTION, SUMMARY, TICKET } from '../../../testing/support';
import { SupportPage } from './support.page';

@Component({ template: '' })
class Blank {}

const noted = (status: number, code?: string) =>
  new HttpErrorResponse({ status, error: code ? { code } : null });

describe('SupportPage', () => {
  const api = { mine: vi.fn(), open: vi.fn(), questions: vi.fn(), attach: vi.fn() };
  const recorder = { supported: true, record: vi.fn(), pause: vi.fn(), finish: vi.fn() };
  const dictating = signal<TextField | null>(null);

  async function setup({ mine = [SUMMARY], mode = 'user' as Role, questions = [QUESTION] } = {}) {
    vi.resetAllMocks();
    dictating.set(null);
    api.mine.mockResolvedValue(mine);
    api.questions.mockResolvedValue(questions);
    api.open.mockResolvedValue(TICKET);
    api.attach.mockResolvedValue(undefined);
    recorder.finish.mockResolvedValue(null);
    await TestBed.configureTestingModule({
      imports: [SupportPage, translocoTesting()],
      providers: [
        provideRouter([{ path: '**', component: Blank }]),
        { provide: SupportApi, useValue: api },
        { provide: AuthService, useValue: fakeAuth(mode) },
        {
          provide: VoiceControlService,
          useValue: { supported: true, dictating, hears: () => false },
        },
        { provide: SOUND_RECORDER, useValue: recorder },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(SupportPage);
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
      write: (text: string) => {
        const field = el.querySelector<HTMLTextAreaElement>('#text')!;
        field.value = text;
        field.dispatchEvent(new Event('input'));
      },
      send: async () => {
        el.querySelector('form')!.dispatchEvent(new Event('submit'));
        await settle();
      },
      shown: () => [...el.querySelectorAll('[id^=part-]:not([hidden])')].map((p) => p.id.slice(5)),
      alert: () => el.querySelector('[role=alert]')?.textContent?.trim(),
    };
  }

  it('starts with frequent questions, a new request and my requests', async () => {
    const { el } = await setup();
    expect([...el.querySelectorAll('.choices a')].map((a) => a.textContent)).toEqual(
      expect.arrayContaining(['Часті питання', 'Нове звернення', 'Мої звернення']),
    );
    expect(el.querySelector('app-parts > .choices')!.textContent).toContain('Є відповідь: 1');
  });

  it('answers a frequent question and, when that did not help, takes it into the request', async () => {
    const { el, fixture, settle, write, send } = await setup();
    expect(api.questions).toHaveBeenCalledWith('uk');
    await openPart(fixture, 'questions');
    const link = el.querySelector<HTMLAnchorElement>('.questions a')!;
    expect(link.textContent).toBe(QUESTION.question);
    expect(link.getAttribute('href')).toBe('/?part=q1');

    await openPart(fixture, 'q1');
    expect(el.querySelector('h2.question')?.textContent?.trim()).toBe(QUESTION.question);
    expect(el.querySelector('#part-q1')!.textContent).toContain(QUESTION.answer);
    el.querySelector<HTMLButtonElement>('#part-q1 button')!.click();
    await settle();
    expect(el.querySelector('.about')?.textContent).toContain(QUESTION.question);
    write('Гучність найбільша, а він мовчить.');
    await send();
    expect(api.open).toHaveBeenCalledWith({
      subject: `Про питання: «${QUESTION.question}»`,
      text: 'Гучність найбільша, а він мовчить.',
      urgent: false,
    });

    await openPart(fixture, 'q1');
    el.querySelector<HTMLButtonElement>('#part-q1 button')!.click();
    await settle();
    await openPart(fixture, 'mine');
    await openPart(fixture, 'new');
    expect(el.querySelector('.about')).toBeNull();
  });

  it('says when there are no frequent questions or they did not come', async () => {
    let page = await setup({ questions: [] });
    expect(page.el.querySelector('#part-questions .empty')?.textContent).toContain('ще немає');
    TestBed.resetTestingModule();
    page = await setup({ questions: Promise.reject(noted(503)) as never });
    expect(page.el.querySelector('#part-questions .empty')?.textContent).toContain('Не вдалося');
  });

  it('asks one thing, makes the title of it and then leads home or to the conversation', async () => {
    const { el, fixture, shown, write, send, settle } = await setup();
    await openPart(fixture, 'new');
    write(' Пристрій мовчить. Я вмикав його двічі. ');
    el.querySelector<HTMLInputElement>('.urgent input')!.click();
    await settle();
    api.open.mockResolvedValue({ ...TICKET, urgent: true });
    await send();
    expect(api.open).toHaveBeenCalledWith({
      subject: 'Пристрій мовчить',
      text: 'Пристрій мовчить. Я вмикав його двічі.',
      urgent: true,
    });
    expect(shown()).toEqual(['sent']);
    expect(el.querySelector('h2.question')?.textContent?.trim()).toBe('Звернення надіслано');
    expect(el.querySelector('#part-sent')!.textContent).toContain('серед перших');
    const links = [...el.querySelectorAll<HTMLAnchorElement>('#part-sent a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/', '/support/t1']);
    expect(api.mine).toHaveBeenCalledTimes(2);
    expect(el.querySelector<HTMLTextAreaElement>('#text')!.value).toBe('');
    expect(api.attach).not.toHaveBeenCalled();
  });

  it('sends the voice with the dictated words, unless the person leaves it out', async () => {
    const { el, write, send, settle } = await setup();
    const sound = new Blob(['sound'], { type: 'audio/webm' });
    recorder.finish.mockResolvedValue(sound);
    expect(el.querySelector('.keep-voice')).toBeNull();
    const dictate = async () => {
      dictating.set(el.querySelector<HTMLTextAreaElement>('#text')!);
      await settle();
      dictating.set(null);
      write('Не чує мене');
      await settle();
    };
    await dictate();
    expect(el.querySelector('.keep-voice')).not.toBeNull();
    api.attach.mockRejectedValue(noted(503));
    await send();
    expect(api.attach).toHaveBeenCalledWith('t1', 'm1', sound);
    expect(el.querySelector('[role=alert]')).toBeNull();

    api.attach.mockClear();
    await dictate();
    el.querySelector<HTMLInputElement>('.keep-voice input')!.click();
    await send();
    expect(api.attach).not.toHaveBeenCalled();

    await dictate();
    write('');
    await settle();
    expect(el.querySelector('.keep-voice')).toBeNull();
  });

  it('says when the recording was too long to go with the words', async () => {
    const { el, fixture, write, send, settle } = await setup();
    await openPart(fixture, 'new');
    dictating.set(el.querySelector<HTMLTextAreaElement>('#text')!);
    await settle();
    dictating.set(null);
    recorder.finish.mockResolvedValue(new Blob([new Uint8Array(2 * 1024 * 1024 + 1)]));
    write('Не чує мене');
    await send();
    expect(api.attach).not.toHaveBeenCalled();
    expect(el.querySelector('#part-sent')!.textContent).toContain('запис голосу задовгий');
  });

  it('does not ask to send again when only the list could not be refreshed', async () => {
    const { el, fixture, alert, write, send, shown } = await setup({ mine: [] });
    await openPart(fixture, 'new');
    write('Не чує мене');
    api.mine.mockRejectedValue(noted(503));
    await send();
    expect(alert()).toBeUndefined();
    expect(shown()).toEqual(['sent']);
    expect(el.querySelector('ul.tickets a')?.getAttribute('href')).toBe('/support/t1');
  });

  it('knows about words that would be lost', async () => {
    const { fixture, write, send } = await setup();
    expect(fixture.componentInstance.hasUnsaved()).toBe(false);
    write('Не чує');
    expect(fixture.componentInstance.hasUnsaved()).toBe(true);
    await send();
    expect(fixture.componentInstance.hasUnsaved()).toBe(false);
  });

  it('does not send an empty request and says what went wrong', async () => {
    const { alert, write, send } = await setup();
    await send();
    expect(api.open).not.toHaveBeenCalled();
    expect(alert()).toContain('Напишіть або скажіть');
    api.open.mockRejectedValue(noted(400, 'InvalidText'));
    write('Т');
    await send();
    expect(alert()).toContain('Повідомлення');
  });

  it('lists my requests with their state', async () => {
    const { el } = await setup();
    const row = el.querySelector('ul.tickets li')!;
    expect(row.textContent).toContain('Пристрій мовчить');
    expect(row.textContent).toContain('Є відповідь');
    expect(row.querySelector('a')?.getAttribute('href')).toBe('/support/t1');
    TestBed.resetTestingModule();
    const empty = await setup({ mine: [] });
    expect(empty.el.querySelector('#part-mine .empty')?.textContent).toContain(
      'Звернень ще немає. Написати нам можна в розділі «Нове звернення».',
    );
  });

  it('shows a helper everything at once and opens the conversation after sending', async () => {
    const { el, shown, write, send } = await setup({ mode: 'helper' });
    expect(shown()).toEqual(['questions', 'new', 'mine']);
    expect(el.querySelector('details')?.textContent).toContain(QUESTION.answer);
    expect(el.querySelector('.urgent')).toBeNull();
    write('Навчання стоїть');
    await send();
    expect(TestBed.inject(Router).url).toBe('/support/t1');
  });
});
