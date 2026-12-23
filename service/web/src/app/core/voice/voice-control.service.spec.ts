import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DOCUMENT } from '@angular/core';
import { Subject } from 'rxjs';
import { VoiceControlService } from './voice-control.service';
import { SPEECH_INPUT, SPEECH_OUTPUT, SpeechInput, SpeechOutput } from './speech';
import { Assistant } from '../assistant/assistant';
import { Narrator } from '../narrator/narrator';
import { AuthService } from '../auth/auth.service';
import { fakeAuth } from '../../../testing/auth';
import { translocoTesting } from '../../../testing/i18n';

class FakeInput implements SpeechInput {
  supported = true;
  heard = new Subject<string>();
  lang = '';
  listen(lang: string) {
    this.lang = lang;
    return this.heard.asObservable();
  }
}

class FakeOutput implements SpeechOutput {
  supported = true;
  said: string[] = [];
  speaking = false;
  cancelled = 0;
  finish: () => void = () => undefined;
  speak(text: string) {
    this.said.push(text);
    return new Promise<void>((resolve) => (this.finish = resolve));
  }
  cancel() {
    this.cancelled++;
    this.speaking = false;
    this.finish();
  }
  isSpeaking() {
    return this.speaking;
  }
  async hasVoice() {
    return true;
  }
}

describe('VoiceControlService', () => {
  let voice: VoiceControlService;
  let input: FakeInput;
  let output: FakeOutput;
  let router: Router;
  let announced: string[];
  const auth = {
    ...fakeAuth('helper', 'user'),
    logout: vi.fn(async () => undefined),
  };

  beforeEach(() => {
    input = new FakeInput();
    output = new FakeOutput();
    announced = [];
    auth.logout.mockClear();
    localStorage.clear();
    auth.isAuthenticated.set(true);
    auth.mode.set('helper');
    localStorage.setItem('sensepath.voiceNotice', 'seen');
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: SPEECH_INPUT, useValue: input },
        { provide: SPEECH_OUTPUT, useValue: output },
        { provide: AuthService, useValue: auth },
        {
          provide: LiveAnnouncer,
          useValue: { announce: async (t: string) => void announced.push(t) },
        },
      ],
    });
    voice = TestBed.inject(VoiceControlService);
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
  });

  function pageWith(text: string): HTMLElement {
    const main = TestBed.inject(DOCUMENT).createElement('main');
    main.id = 'main-content';
    main.textContent = text;
    TestBed.inject(DOCUMENT).body.appendChild(main);
    return main;
  }

  it('starts listening in Ukrainian and says so', () => {
    voice.start();
    expect(voice.active()).toBe(true);
    expect(input.lang).toBe('uk-UA');
    expect(output.said).toEqual(['Слухаю']);
    expect(announced).toEqual(['Слухаю']);
  });

  it('opens and lists only the pages of the current mode', () => {
    auth.mode.set('user');
    voice.start();
    input.heard.next('навчання');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(output.said.at(-1)).toContain('в іншому режимі сайту: Помічник');
    input.heard.next('режим сайту');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/settings/mode');

    input.heard.next('мої речі');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/datasets');
    expect(output.said.at(-1)).toContain('Мої речі');

    input.heard.next('допомога');
    expect(output.said.at(-1)).toContain('мої речі, налаштування, пристрої');
    expect(output.said.at(-1)).toContain('гучність 60');
    expect(output.said.at(-1)).not.toContain('навчання');
    expect(output.said.at(-1)).not.toContain('увійти');
  });

  it('tells a guest how to come in', () => {
    auth.isAuthenticated.set(false);
    auth.mode.set(null);
    voice.start();
    input.heard.next('допомога');
    expect(output.said.at(-1)).toContain(
      'головна, увійти, реєстрація, прочитай сторінку, читай уголос, не читай уголос, стоп.',
    );
  });

  it('says who recognises speech before the microphone is on for the first time', () => {
    localStorage.removeItem('sensepath.voiceNotice');
    voice.toggle();
    expect(voice.notice()).toBe(true);
    expect(voice.active()).toBe(false);
    expect(input.lang).toBe('');
    expect(output.said.at(-1)).toContain('Google');
    expect(announced.at(-1)).toContain('Google');

    voice.toggle();
    expect(voice.notice()).toBe(false);
    expect(voice.active()).toBe(true);

    voice.toggle();
    voice.toggle();
    expect(voice.notice()).toBe(false);
    expect(voice.active()).toBe(true);
  });

  it('keeps the microphone off when the person does not agree, and asks again next time', () => {
    localStorage.removeItem('sensepath.voiceNotice');
    voice.toggle();
    voice.silence();
    expect(voice.notice()).toBe(false);
    expect(output.cancelled).toBe(1);

    voice.toggle();
    expect(voice.notice()).toBe(true);
    expect(voice.active()).toBe(false);
  });

  it('explains when the browser cannot recognise speech', () => {
    input.supported = false;
    voice.start();
    expect(voice.active()).toBe(false);
    expect(announced[0]).toContain('не підтримує');
  });

  it('navigates on a page command', () => {
    voice.start();
    input.heard.next('Відкрий мій профіль');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/profile');
    expect(output.said.at(-1)).toBe('Відкриваю: Профіль');
  });

  it('opens the datasets by voice', () => {
    voice.start();
    input.heard.next('мої датасети');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/datasets');
    expect(output.said.at(-1)).toBe('Відкриваю: Датасети');
  });

  it('opens training and models by voice', () => {
    voice.start();
    input.heard.next('навчання');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/training');
    input.heard.next('мої моделі');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/models');
    expect(output.said.at(-1)).toBe('Відкриваю: Моделі');
  });

  it('reads the help', () => {
    voice.start();
    input.heard.next('допомога');
    expect(output.said.at(-1)).toContain('Доступні команди');
  });

  it('reads the main content of the page', () => {
    const main = pageWith('  Вітаємо   в SensePath ');
    voice.start();
    input.heard.next('прочитай сторінку');
    expect(output.said.at(-1)).toBe('Вітаємо в SensePath');
    main.remove();
  });

  it('makes a pause between a heading and the text below it', () => {
    const main = pageWith('');
    // jsdom has no layout and so no innerText.
    Object.defineProperty(main, 'innerText', { value: 'Моделі\n\nУсього:\t2\nГотово.\nДалі' });
    voice.start();
    input.heard.next('прочитай сторінку');
    expect(output.said.at(-1)).toBe('Моделі. Усього: 2. Готово. Далі');
    main.remove();
  });

  it('reads only the chosen option of a list', () => {
    const main = pageWith('');
    main.innerHTML =
      '<label>Гучніше\n<select><option>вгору</option><option>вниз</option></select></label>';
    main.querySelector('select')!.value = 'вниз';
    voice.start();
    input.heard.next('прочитай сторінку');
    expect(output.said.at(-1)).toBe('Гучніше: вниз.');
    expect(document.querySelectorAll('main').length).toBe(1);
    main.remove();
  });

  it('reads a page aloud only once: the screen reader can read it by itself', () => {
    const main = pageWith('Вітаємо в SensePath');
    voice.start();
    announced.length = 0;
    input.heard.next('прочитай сторінку');
    expect(announced).toEqual([]);

    output.supported = false;
    input.heard.next('прочитай сторінку');
    expect(announced).toEqual(['Вітаємо в SensePath']);
    main.remove();
  });

  it('offers to stop a long reading until it ends', async () => {
    const main = pageWith('Довга сторінка. '.repeat(20));
    voice.start();
    expect(voice.reading()).toBe(false);
    input.heard.next('прочитай сторінку');
    expect(voice.reading()).toBe(true);
    output.finish();
    await vi.waitFor(() => expect(voice.reading()).toBe(false));
    main.remove();
  });

  it('stops reading on "стоп" and goes on listening', async () => {
    const main = pageWith('Довга сторінка. '.repeat(20));
    voice.start();
    input.heard.next('прочитай сторінку');
    output.speaking = true;

    input.heard.next('кнопка стоп і довгий текст самої сторінки');
    expect(output.cancelled).toBe(0);

    input.heard.next('Стоп.');
    await Promise.resolve();
    expect(output.cancelled).toBe(1);
    expect(voice.reading()).toBe(false);
    expect(voice.active()).toBe(true);
    main.remove();
  });

  it('does not take the end of an older phrase for the end of a newer one', async () => {
    const main = pageWith('Довга сторінка. '.repeat(20));
    voice.start();
    const finishOlder = output.finish;
    input.heard.next('прочитай сторінку');
    finishOlder();
    await Promise.resolve();
    expect(voice.reading()).toBe(true);
    main.remove();
  });

  it('logs out by voice', async () => {
    voice.start();
    input.heard.next('вийти');
    await Promise.resolve();
    expect(auth.logout).toHaveBeenCalled();
  });

  it('logs out only when nothing else was said: a screen reader reads the "Вийти" button aloud', () => {
    voice.start();
    input.heard.next('Вийти кнопка');
    expect(auth.logout).not.toHaveBeenCalled();
    expect(output.said.at(-1)).toContain('скажіть лише «вийти»');

    input.heard.next('Вихід з акаунта.');
    expect(auth.logout).toHaveBeenCalledTimes(1);
  });

  it('stops listening on "стоп"', () => {
    voice.start();
    input.heard.next('стоп');
    expect(voice.active()).toBe(false);
    expect(output.said.at(-1)).toBe('Голосове керування вимкнено');
  });

  it('says it did not understand unknown phrases', () => {
    voice.start();
    input.heard.next('яка погода');
    expect(output.said.at(-1)).toBe('Не зрозумів команду «яка погода». Скажіть «допомога».');
  });

  it('ignores what it hears while it is speaking itself', () => {
    voice.start();
    output.speaking = true;
    input.heard.next('головна');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('opens device settings, devices and packages by voice', () => {
    auth.mode.set('user');
    voice.start();
    input.heard.next('налаштування пристрою');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/settings');
    input.heard.next('мої пристрої');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/devices');
    input.heard.next('пакети');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/packages');
    expect(output.said.at(-1)).toBe('Відкриваю: Пакети');
    input.heard.next('оплата');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/billing');
    input.heard.next('написати в підтримку');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/support');
  });

  it('lets the open page answer its own commands first', () => {
    const heard: string[] = [];
    const remove = voice.setPageHandler((text) => {
      heard.push(text);
      return text.includes('гучність') ? 'Гучність 60' : null;
    });
    voice.start();

    input.heard.next('гучність 60');
    expect(output.said.at(-1)).toBe('Гучність 60');

    input.heard.next('мій профіль');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/profile');
    expect(heard).toEqual(['гучність 60', 'мій профіль']);

    remove();
    input.heard.next('гучність 60');
    expect(output.said.at(-1)).toContain('Не зрозумів');
  });

  it('keeps a newer page handler when an older page removes its own', () => {
    const removeOld = voice.setPageHandler(() => 'old');
    voice.setPageHandler(() => 'new');
    removeOld();
    voice.start();

    input.heard.next('будь-що');

    expect(output.said.at(-1)).toBe('new');
  });

  it('turns itself off and says why when there is no microphone or no network', () => {
    voice.start();
    input.heard.error('not-allowed');
    expect(voice.active()).toBe(false);
    expect(output.said.at(-1)).toContain('мікрофон');
    expect(output.said.at(-1)).toContain('інтернет');
  });

  it('leaves the talking to the own screen reader of the person', () => {
    TestBed.inject(Narrator).useOwnReader();
    const main = pageWith('Вітаємо в SensePath');
    voice.start();
    input.heard.next('прочитай сторінку');
    expect(output.said).toEqual([]);
    expect(announced).toEqual(['Слухаю', 'Вітаємо в SensePath']);
    expect(voice.reading()).toBe(false);
    main.remove();
  });

  it('turns reading of the site on and off by voice', async () => {
    const narrator = TestBed.inject(Narrator);
    voice.start();
    input.heard.next('читай уголос');
    expect(narrator.on()).toBe(true);
    input.heard.next('не читай уголос');
    expect(narrator.on()).toBe(false);
  });

  it('writes into a field and presses buttons of the page by voice', async () => {
    const main = pageWith('');
    main.innerHTML = '<label>Назва <input></label><button>Зберегти</button>';
    const pressed = vi.fn();
    main.querySelector('button')!.addEventListener('click', pressed);
    voice.start();
    await vi.waitFor(() => {
      input.heard.next('поле назва');
      expect(output.said.at(-1)).toContain('Назва. Диктуйте.');
    });
    input.heard.next('мої ключі');
    expect(main.querySelector('input')!.value).toBe('Мої ключі');
    input.heard.next('готово');
    expect(voice.active()).toBe(true);
    input.heard.next('натисни зберегти');
    expect(pressed).toHaveBeenCalled();
    main.remove();
  });

  it('turns the microphone on for one field and off after it', async () => {
    const main = pageWith('');
    main.innerHTML = '<label>Назва <input></label>';
    const field = main.querySelector('input')!;
    await voice.dictate(field);
    expect(voice.dictating()).toBe(field);
    expect(output.said).not.toContain('Слухаю');
    input.heard.next('ключі');
    input.heard.next('готово');
    expect(field.value).toBe('Ключі');
    expect(voice.active()).toBe(false);
    expect(output.said.at(-1)).toBe('Готово.');

    await voice.dictate(field);
    await voice.dictate(field);
    expect(voice.active()).toBe(false);
    main.remove();
  });

  it('asks about the microphone before the first dictation too', async () => {
    localStorage.removeItem('sensepath.voiceNotice');
    const main = pageWith('');
    main.innerHTML = '<label>Назва <input></label>';
    const field = main.querySelector('input')!;
    await voice.dictate(field);
    expect(voice.notice()).toBe(true);
    expect(voice.active()).toBe(false);
    voice.toggle();
    await vi.waitFor(() => expect(voice.dictating()).toBe(field));
    expect(voice.notice()).toBe(false);
    main.remove();
  });

  it('answers a question instead of taking the command inside it', async () => {
    voice.start();
    input.heard.next('як навчити модель');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(output.said.at(-1)).toContain('Почати навчання');

    input.heard.next('перейти');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/training');
    input.heard.next('перейти');
    expect(output.said.at(-1)).toContain('Спершу поставте питання');
  });

  it('still opens the page named after "перейти"', () => {
    voice.start();
    input.heard.next('перейти в моделі');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/models');
  });

  it('answers a phrase without a question word when no command fits, or suggests a question', () => {
    voice.start();
    input.heard.next('забула пароль');
    expect(output.said.at(-1)).toContain('Надіслати посилання');
    input.heard.next('пакет і модель');
    expect(output.said.at(-1)).toMatch(/^Не зрозумів.*Можливо, ви хотіли запитати/);
  });

  it('writes a question down when it is dictated into a field', async () => {
    const main = pageWith('');
    main.innerHTML = '<label>Тема <input></label>';
    await voice.dictate(main.querySelector('input')!);
    input.heard.next('як навчити модель');
    expect(main.querySelector('input')!.value).toBe('Як навчити модель');
    main.remove();
  });

  it('opens the modes, not the assistant, on "режим помічник"', () => {
    const open = vi.spyOn(TestBed.inject(Assistant), 'open').mockResolvedValue();
    voice.start();
    input.heard.next('режим помічник');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/settings/mode');
    expect(open).not.toHaveBeenCalled();
  });

  it('gives a hint and the next step, and opens the assistant', async () => {
    const assistant = TestBed.inject(Assistant);
    vi.spyOn(assistant, 'open').mockResolvedValue();
    vi.spyOn(assistant, 'nextStepAloud').mockResolvedValue('Зберіть пакет.');
    voice.start();
    input.heard.next('підкажи');
    expect(output.said.at(-1)).toContain('Це головна сторінка');
    input.heard.next('що далі');
    await vi.waitFor(() => expect(output.said.at(-1)).toBe('Зберіть пакет.'));
    input.heard.next('відкрий асистента');
    expect(assistant.open).toHaveBeenCalled();
  });
});
