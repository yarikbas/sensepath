import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { AssistantSwitch } from '../../core/assistant/assistant-switch';
import { AuthService } from '../../core/auth/auth.service';
import { Letter, SentLetter } from '../../core/auth/letter';
import { PageVoiceHandler, VoiceControlService } from '../../core/voice/voice-control.service';
import { translocoTesting } from '../../../testing/i18n';
import { ErrorStateMatcher } from '@angular/material/core';
import { WrongAnswer } from '../../core/ui/wrong-answer';
import { ConfirmPage } from './confirm.page';

describe('ConfirmPage', () => {
  const auth = {
    mode: () => null,
    confirmCode: vi.fn(),
    resendLetter: vi.fn(),
    joinSession: vi.fn(),
  };
  const assistant = { on: signal(false) };
  const tell = vi.fn();
  const LETTER: SentLetter = {
    codeId: 'c1',
    email: 'olena@example.com',
    sentAt: 0,
    purpose: 'login' as const,
  };

  async function setup(letter: SentLetter | null = LETTER, returnUrl?: string) {
    tell.mockClear();
    auth.confirmCode.mockReset().mockResolvedValue(undefined);
    auth.resendLetter.mockReset().mockResolvedValue(undefined);
    auth.joinSession.mockReset().mockResolvedValue(false);
    let say: PageVoiceHandler = () => null;
    TestBed.configureTestingModule({
      imports: [ConfirmPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: ErrorStateMatcher, useExisting: WrongAnswer },
        { provide: AuthService, useValue: auth },
        { provide: AssistantSwitch, useValue: assistant },
        { provide: Letter, useValue: { sent: signal(letter), expired: signal(false) } },
        {
          provide: VoiceControlService,
          useValue: {
            supported: true,
            tell,
            dictating: signal(null),
            hears: () => false,
            setPageHandler: (handler: PageVoiceHandler) => {
              say = handler;
              return () => undefined;
            },
          },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap: convertToParamMap(returnUrl ? { returnUrl } : {}) },
          },
        },
      ],
    });
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ConfirmPage);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r, 0));
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    const type = async (words: string) => {
      const input = el.querySelector('input')!;
      input.value = words;
      input.dispatchEvent(new Event('input'));
      el.querySelector('form')!.dispatchEvent(new Event('submit'));
      await settle();
    };
    return { el, fixture, router, settle, type, say: (text: string) => say(text) };
  }

  it('takes the typed words and goes to the page the person wanted', async () => {
    const { el, router, type } = await setup(LETTER, '/packages');
    expect(el.textContent).toContain('olena@example.com');
    await type('яблуко море літак');
    expect(auth.confirmCode).toHaveBeenCalledWith('яблуко море літак');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/packages');
    expect(tell).not.toHaveBeenCalled();
  });

  it('does not offer sign-in on a recovery letter', async () => {
    const { el } = await setup({ ...LETTER, purpose: 'password' as const });
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('a[href="/login"]')).not.toBeNull();
  });

  it('does not count the form command as words from the letter', async () => {
    const { say, el } = await setup();
    expect(say('ввести форму')).toContain('Скажіть три слова');
    expect(say('ввести в форму')).toContain('Скажіть три слова');
    expect(el.querySelector('input')!.value).toBe('');
    expect(auth.confirmCode).not.toHaveBeenCalled();
  });

  it('says thanks aloud when the assistant is on', async () => {
    assistant.on.set(true);
    const { type } = await setup();
    await type('яблуко море літак');
    expect(tell).toHaveBeenCalledWith('Дякую! Пристрій підтверджено, ви ввійшли.');
    assistant.on.set(false);
  });

  it('signs in as soon as three words have been said, without any button', async () => {
    const { say, settle } = await setup();
    expect(say('Яблуко, море, літак')).toContain('Перевіряю');
    await settle();
    expect(auth.confirmCode).toHaveBeenCalledWith('яблуко море літак');
  });

  it('collects words said one by one and keeps silent, so that it hears the next one', async () => {
    const { el, say, settle } = await setup();
    expect(say('яблуко')).toBe('');
    expect(say('море')).toBe('');
    await settle();
    expect(auth.confirmCode).not.toHaveBeenCalled();
    expect(el.querySelector('input')!.value).toBe('яблуко море');
    expect(say('спочатку')).toContain('стерто');
    say('літак');
    say('море яблуко');
    await settle();
    expect(auth.confirmCode).toHaveBeenCalledWith('літак море яблуко');
  });

  it('says what it has heard when the next word does not come', async () => {
    const { say } = await setup();
    vi.useFakeTimers();
    say('яблуко');
    vi.advanceTimersByTime(3000);
    say('море');
    vi.advanceTimersByTime(3000);
    expect(tell).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    expect(tell).toHaveBeenCalledExactlyOnceWith('Чую: яблуко море. Скажіть решту слів із листа.');
    say('літак');
    vi.advanceTimersByTime(9000);
    expect(tell).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('leaves the commands of the site alone', async () => {
    const { say, settle } = await setup();
    expect(say('на головну')).toBeNull();
    expect(say('що тут робити')).toBeNull();
    expect(say('а це вже дуже довга розмова про щось зовсім інше')).toBeNull();
    await settle();
    expect(auth.confirmCode).not.toHaveBeenCalled();
  });

  it('explains wrong words and takes them again from the first one', async () => {
    const { el, say, settle, router } = await setup();
    auth.confirmCode.mockRejectedValueOnce(new HttpErrorResponse({ status: 400 }));
    say('яблуко море потяг');
    await settle();
    expect(el.querySelector('mat-error')?.textContent).toContain('не збіглися');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    say('яблуко море літак');
    await settle();
    expect(auth.confirmCode).toHaveBeenLastCalledWith('яблуко море літак');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/');
  });

  it('goes on when the words have already let the person in from another tab', async () => {
    const { el, type, router } = await setup();
    auth.confirmCode.mockRejectedValueOnce(new HttpErrorResponse({ status: 400 }));
    auth.joinSession.mockResolvedValue(true);
    await type('яблуко море літак');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/');
    expect(el.querySelector('mat-error')).toBeNull();
  });

  it('shows that spoken words were wrong although nobody has touched the page', async () => {
    const { el, fixture, say } = await setup();
    el.querySelector('input')!.focus();
    await fixture.whenStable();
    auth.confirmCode.mockRejectedValueOnce(new HttpErrorResponse({ status: 400 }));
    say('яблуко море потяг');
    await fixture.whenStable();
    expect(el.querySelector('mat-error')?.textContent).toContain('не збіглися');
  });

  it('empties the field by any word for it', async () => {
    const { el, say, settle } = await setup();
    for (const word of ['очистити', 'стерти', 'зітри']) {
      say('яблуко');
      expect(say(word)).toContain('стерто');
      await settle();
      expect(el.querySelector('input')!.value).toBe('');
    }
  });

  it('does not blame the words when the service is down', async () => {
    const { el, type } = await setup();
    auth.confirmCode.mockRejectedValue(new HttpErrorResponse({ status: 503 }));
    await type('яблуко море літак');
    expect(el.querySelector('mat-error')).toBeNull();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('недоступний');
  });

  it('sends a new letter by the button and by voice', async () => {
    const { el, say, settle } = await setup();
    el.querySelector<HTMLButtonElement>('button.again')!.click();
    await settle();
    expect(auth.resendLetter).toHaveBeenCalledWith();
    expect(el.querySelector('[role="status"]')?.textContent).toContain(
      'Запит на новий лист прийнято',
    );
    say('надішли новий лист');
    await settle();
    expect(auth.resendLetter).toHaveBeenCalledTimes(2);
  });

  it('leads to the login page when this browser has asked for no letter', async () => {
    const { el } = await setup(null);
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('a[href="/login"]')).not.toBeNull();
  });

  it('goes on with the words by «далі» and never takes it for one of them', async () => {
    const { el, say, settle } = await setup();
    expect(say('далі')).toContain('Скажіть три слова');
    expect(el.querySelector('input')!.value).toBe('');
    const field = el.querySelector('input')!;
    field.value = 'яблуко море літак';
    field.dispatchEvent(new Event('input'));
    expect(say('далі')).toContain('Перевіряю');
    await settle();
    expect(auth.confirmCode).toHaveBeenCalledWith('яблуко море літак');
  });

  it('leaves the name of a button to the button, though it has three words too', async () => {
    const { el, say } = await setup();
    expect(el.textContent).toContain('Ввести іншу пошту');
    expect(say('ввести іншу пошту')).toBeNull();
    expect(el.querySelector('input')!.value).toBe('');
  });

  it('does not take an ordinary phrase for the words of the letter', async () => {
    const { say, settle } = await setup();
    for (const phrase of ['я не знаю', 'що це таке', 'ще раз будь ласка не треба']) {
      expect(say(phrase)).toBeNull();
    }
    await settle();
    expect(auth.confirmCode).not.toHaveBeenCalled();
  });

  it('keeps the words that were typed when a new letter could not be sent', async () => {
    const { el, settle } = await setup();
    auth.resendLetter.mockRejectedValue(
      new HttpErrorResponse({ status: 429, error: { code: 'LetterLimit' } }),
    );
    const input = el.querySelector('input')!;
    input.value = 'яблуко море літак';
    input.dispatchEvent(new Event('input'));

    el.querySelector<HTMLButtonElement>('button.again')!.click();
    await settle();

    expect(input.value).toBe('яблуко море літак');
    expect(el.querySelector('[role="status"]')?.textContent).toContain('останнього листа');
  });
});
