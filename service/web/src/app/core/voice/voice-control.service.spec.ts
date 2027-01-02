import { TestBed } from '@angular/core/testing';
import { NavigationStart, Router, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DOCUMENT, signal } from '@angular/core';
import { Back } from '../screens/back';
import { VoiceControlService } from './voice-control.service';
import { CommandMeaning } from './meaning/command-meaning';
import { PHRASE_VECTORS } from './meaning/phrase-vectors';
import { SPEECH_INPUT, SPEECH_OUTPUT, SpeechInput } from './speech';
import { Assistant } from '../assistant/assistant';
import { SiteLanguage } from '../i18n/site-language';
import { Narrator } from '../narrator/narrator';
import { News } from '../news/news.service';
import { AuthService } from '../auth/auth.service';
import { OpenPage } from '../site-map/site-map';
import { fakeAuth } from '../../../testing/auth';
import { translocoTesting } from '../../../testing/i18n';
import { FakePhraseVectors } from '../../../testing/phrase-vectors';
import { FakeMicrophone, FakeSpeech } from '../../../testing/speech';

describe('VoiceControlService', () => {
  let voice: VoiceControlService;
  let input: FakeMicrophone;
  let output: FakeSpeech;
  let vectors: FakePhraseVectors;
  let router: Router;
  let announced: string[];
  const auth = {
    ...fakeAuth('helper', 'user'),
    logout: vi.fn(async () => undefined),
  };

  const news = signal<unknown[]>([]);

  beforeEach(() => {
    news.set([]);
    input = new FakeMicrophone();
    output = new FakeSpeech();
    vectors = new FakePhraseVectors();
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
        { provide: PHRASE_VECTORS, useValue: vectors },
        { provide: AuthService, useValue: auth },
        { provide: News, useValue: { all: news } },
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

  /** The part that waits for answers is loaded a moment after the microphone. */
  async function offered(phrase: string): Promise<void> {
    await vi.waitFor(() => {
      input.heard.next(phrase);
      expect(output.said.at(-1)).toContain('Ви мали на увазі');
    });
  }

  it('goes on listening when another window or a prompt takes the focus', () => {
    voice.start();
    window.dispatchEvent(new Event('blur'));
    // Whoever speaks to the site has no way to call a microphone back by hand.
    expect(input.listening).toBe(1);
  });

  describe('a field whose page takes the words itself', () => {
    let field: HTMLInputElement;
    const take = vi.fn<(text: string) => string | null>();

    beforeEach(() => {
      const main = pageWith('');
      main.innerHTML = '<label>Три слова <input data-own-voice></label>';
      field = main.querySelector('input')!;
      take.mockReset().mockReturnValue(null);
      voice.setPageHandler(take);
    });
    afterEach(() => field.closest('main')!.remove());

    it('is shown as listening as long as the assistant listens', () => {
      expect(voice.hears(field)).toBe(false);
      voice.start();
      expect(voice.hears(field)).toBe(true);
      expect(voice.hears(document.createElement('input'))).toBe(false);
      voice.stop();
      expect(voice.hears(field)).toBe(false);
    });

    it('does not send a person whose words did not fit to «ввести в форму»', () => {
      voice.start();
      input.heard.next('кіт річка ліс');
      expect(output.said.at(-1)).toBe('Не розчув. Просто скажіть три слова з листа одне за одним.');
    });

    it('keeps its own microphone on until all the words are there', async () => {
      await voice.dictate(field);
      expect(voice.hears(field)).toBe(true);
      take.mockImplementation((text) => {
        field.value = `${field.value} ${text}`.trim();
        return field.value.split(' ').length < 3 ? '' : 'Перевіряю.';
      });
      input.heard.next('яблуко');
      expect(voice.hears(field)).toBe(true);
      input.heard.next('річка вікно');
      expect(output.said.at(-1)).toBe('Перевіряю.');
      expect(voice.active()).toBe(false);
      expect(voice.hears(field)).toBe(false);
    });

    it('turns its own microphone off with the second press', async () => {
      await voice.dictate(field);
      await voice.dictate(field);
      expect(voice.active()).toBe(false);
    });
  });

  it('pauses in hidden tabs', async () => {
    voice.start();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(input.listening).toBe(0);
    vi.restoreAllMocks();
    document.dispatchEvent(new Event('visibilitychange'));
    expect(input.listening).toBe(1);
  });

  it.each(['blur', 'hidden'])(
    'does not take a yes said after %s for an answer until the question is asked again',
    async (way) => {
      const main = pageWith('');
      main.innerHTML = '<button data-voice-confirm>Видалити</button>';
      const pressed = vi.fn();
      main.querySelector('button')!.onclick = pressed;
      voice.start();
      await vi.waitFor(() => {
        input.heard.next('натисни видалити');
        expect(output.said.at(-1)).toContain('«так»');
      });

      if (way === 'blur') {
        window.dispatchEvent(new Event('blur'));
      } else {
        const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
        document.dispatchEvent(new Event('visibilitychange'));
        hidden.mockRestore();
        document.dispatchEvent(new Event('visibilitychange'));
      }
      input.heard.next('так');
      expect(pressed).not.toHaveBeenCalled();

      input.heard.next('повтори');
      expect(output.said.at(-1)).toContain('Видалити');
      input.heard.next('так');
      expect(pressed).toHaveBeenCalledOnce();
      main.remove();
    },
  );

  it.each(['повтори', 'focus'])(
    'presses nothing by a number said in another window until %s',
    async (way) => {
      const main = pageWith('');
      main.innerHTML = '<button>Відкрити профіль</button><button>Відкрити довідку</button>';
      const pressed = vi.fn();
      main.querySelectorAll('button')[1].onclick = pressed;
      voice.start();
      await vi.waitFor(() => {
        input.heard.next('натисни відкрити');
        expect(output.said.at(-1)).toContain('2');
      });

      window.dispatchEvent(new Event('blur'));
      input.heard.next('два');
      expect(pressed).not.toHaveBeenCalled();
      expect(output.said.at(-1)).toContain('Ви в іншому вікні');

      if (way === 'focus') {
        window.dispatchEvent(new Event('focus'));
      } else {
        input.heard.next(way);
        expect(output.said.at(-1)).toContain('1: Відкрити профіль');
      }
      input.heard.next('два');
      expect(pressed).toHaveBeenCalledOnce();
      main.remove();
    },
  );

  it('checks the current configuration before offering general advice about keys', () => {
    auth.mode.set('user');
    vi.spyOn(TestBed.inject(OpenPage), 'id').mockReturnValue('configuration');
    voice.setPageHandler((text) => (text === 'чи є ключі' ? 'Так, ключі є.' : null));
    voice.start();
    input.heard.next('чи є ключі');
    expect(output.said.at(-1)).toBe('Так, ключі є.');
  });

  it('listens in Ukrainian, and who turns it on says why', () => {
    voice.start();
    expect(voice.listening()).toBe(true);
    expect(input.lang).toBe('uk-UA');
    expect(output.said).toEqual([]);
    voice.stop();
    expect(input.listening).toBe(0);
    expect(output.said).toEqual([]);
  });

  it('takes a number on the guest page even before the form handler loads', () => {
    auth.isAuthenticated.set(false);
    voice.start();
    input.heard.next('один');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/login');
    input.heard.next('два');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/register');
  });

  it('changes the language of the site, not of the device', () => {
    const change = vi
      .spyOn(TestBed.inject(SiteLanguage), 'change')
      .mockImplementation(() => undefined);
    voice.start();
    input.heard.next('сайт англійською');
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('opens only the pages of the current mode', () => {
    auth.mode.set('user');
    voice.start();
    input.heard.next('навчання моделей');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(output.said.at(-1)).toContain('в іншому режимі сайту: Помічник');
    input.heard.next('користувачі та ролі');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(output.said.at(-1)).toContain('лише для тих, кому адміністратор дав');
    // One word in common with a page of somebody else is not a wish to open it.
    input.heard.next('історія мого міста');
    expect(output.said.at(-1)).not.toContain('лише для тих');
    input.heard.next('відкрий огляд');
    expect(output.said.at(-1)).toContain('лише для тих');
    input.heard.next('вхід');
    expect(output.said.at(-1)).toBe('Ви вже ввійшли в акаунт.');
    input.heard.next('режим сайту');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/settings/mode');
  });

  it('opens what the words mean in this mode', () => {
    auth.mode.set('user');
    voice.start();
    input.heard.next('мої речі');
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/items');
    input.heard.next('мої датасети');
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/items');
    expect(output.said.at(-1)).toBe('Відкриваю: Мої предмети');
    input.heard.next('моделі');
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/configurations');
    auth.mode.set('helper');
    input.heard.next('моделі');
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/models');
  });

  it('takes a name of a page said in full for the page, even with a command of a form inside', async () => {
    auth.mode.set('user');
    voice.start();
    await vi.waitFor(() => {
      input.heard.next('поле назва');
      expect(output.said.at(-1)).toContain('немає полів');
    });
    input.heard.next('Додати свій предмет');
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/items/new');
  });

  it('sends a guest to the page through the login', () => {
    auth.isAuthenticated.set(false);
    auth.mode.set(null);
    voice.start();
    input.heard.next('моя модель');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/configurations');
  });

  it('tells the rules again, what can be chosen here and what is on the screen', () => {
    auth.mode.set('user');
    voice.start();
    input.heard.next('повтори правила');
    expect(output.said.at(-1)).toContain('скажіть «ввести в форму»');
    input.heard.next('допомога');
    expect(output.said.at(-1)).toContain('скажіть «ввести в форму»');
    expect(output.said.at(-1)).toContain(
      'Можна вибрати: Мої конфігурації, Мої предмети, Мій пристрій, Підтримка, Профіль.',
    );
    const main = pageWith('');
    main.innerHTML = '<h1>Головна сторінка</h1><a href="/device">Мій пристрій</a>';
    input.heard.next('що на екрані');
    expect(output.said.at(-1)).toBe('Головна сторінка. Кнопка 1: «Мій пристрій».');
    main.remove();
  });

  it('tells more about anything after two key words', () => {
    auth.mode.set('user');
    voice.start();
    input.heard.next('Детальніше про створення власної моделі');
    expect(output.said.at(-1)).toContain('модель вчитиметься сама');
    input.heard.next('перейти');
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/items/new');
    input.heard.next('детальніше про підтримку');
    expect(output.said.at(-1)).toMatch(/^Підтримка\. Написати нам/);
    input.heard.next('детальніше');
    expect(output.said.at(-1)).toContain('Звідси можна перейти');
  });

  it('names an opened page once: read aloud, the page does it itself', () => {
    voice.start();
    TestBed.inject(Narrator).set(true);
    input.heard.next('мій профіль');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/profile');
    expect(output.said).toEqual([]);
    input.heard.next('головна');
    expect(output.said.at(-1)).toBe('Ви вже тут: Головна сторінка.');
  });

  it('leads from one part of a page to the list of them when the page is named', () => {
    vi.spyOn(router, 'url', 'get').mockReturnValue('/billing?part=history');
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    TestBed.inject(Back).opened({ earlier: () => null });
    voice.start();
    input.heard.next('підписка');
    expect(navigate).toHaveBeenCalledWith([expect.any(String)], {
      queryParams: { part: null },
      queryParamsHandling: 'merge',
    });
  });

  it('stays in the part that is named, with what is written there', () => {
    auth.mode.set('user');
    vi.spyOn(router, 'url', 'get').mockReturnValue('/support?part=new');
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    TestBed.inject(Back).opened({ earlier: () => null });
    const main = pageWith('');
    main.innerHTML =
      '<h1>Підтримка</h1><app-parts class="open"><section hidden><h2>Часті питання</h2></section><h2>Нове звернення</h2></app-parts>';
    voice.start();
    input.heard.next('написати звернення');
    expect(navigate).not.toHaveBeenCalled();
    expect(output.said.at(-1)).toBe('Ви вже тут: Нове звернення.');
    main.remove();
  });

  it('opens the new password for a guest who asks for it, and the language page when it is named', () => {
    auth.isAuthenticated.set(false);
    voice.start();
    input.heard.next('відновити пароль');
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/set-password');
    auth.isAuthenticated.set(true);
    input.heard.next('мова сайту');
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/profile/voice');
  });

  it('presses the button for a new request when the person wants to ask a question', async () => {
    auth.mode.set('user');
    vi.spyOn(router, 'url', 'get').mockReturnValue('/support');
    const main = pageWith('');
    main.innerHTML =
      '<h1>Підтримка</h1><button>Часті питання</button><button>Нове звернення</button>';
    const pressed = vi.fn();
    main.querySelectorAll('button')[1].addEventListener('click', pressed);
    voice.start();
    await vi.waitFor(() => {
      input.heard.next('поставити питання');
      expect(pressed).toHaveBeenCalled();
    });
    main.remove();
  });

  it('opens support for a person who wants to write a request', () => {
    auth.mode.set('user');
    voice.start();
    input.heard.next('написати звернення');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/support');
  });

  it('presses the button of the page that is open already, when the words name both', async () => {
    vi.spyOn(router, 'url', 'get').mockReturnValue('/billing');
    const button = document.createElement('button');
    button.textContent = 'Оплатити підписку';
    const main = pageWith('');
    main.append(button);
    const pressed = vi.fn();
    button.addEventListener('click', pressed);
    voice.start();
    await vi.waitFor(() => {
      input.heard.next('оплатити підписку');
      expect(pressed).toHaveBeenCalledTimes(1);
    });
    input.heard.next('підписка');
    expect(output.said.at(-1)).toContain('Ви вже тут');
    input.heard.next('скасувати підписку');
    expect(output.said.at(-1)).toContain('Скасовувати нічого не треба');
    input.heard.next('оплатити');
    expect(output.said.at(-1)).toContain('«Оплатити підписку»');
    input.heard.next('так');
    expect(pressed).toHaveBeenCalledTimes(2);
    main.remove();
  });

  it('never makes a new configuration when one has to be deleted', () => {
    voice.start();
    input.heard.next('видалити конфігурацію');
    expect(router.navigateByUrl).not.toHaveBeenCalledWith('/configurations/new');
    input.heard.next('видалити предмет');
    expect(router.navigateByUrl).not.toHaveBeenCalledWith('/items/new');
  });

  it('explains when the browser cannot recognise speech', () => {
    input.supported = false;
    voice.start();
    expect(voice.active()).toBe(false);
    void voice.dictate(document.createElement('input'));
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
    output.instant = true;
    await output.finish();
    await vi.waitFor(() => expect(voice.reading()).toBe(false));
    main.remove();
  });

  it('stops reading on "стоп" and goes on listening', async () => {
    const main = pageWith('Довга сторінка. '.repeat(20));
    voice.start();
    input.heard.next('прочитай сторінку');
    output.speaking = true;

    input.heard.next('кнопка стоп і довгий текст самої сторінки');
    const before = output.cancelled;

    input.heard.next('Стоп.');
    await Promise.resolve();
    expect(output.cancelled).toBe(before + 1);
    expect(voice.reading()).toBe(false);
    expect(voice.active()).toBe(true);
    main.remove();
  });

  it('does not take the end of an older phrase for the end of a newer one', async () => {
    const main = pageWith('Довга сторінка. '.repeat(20));
    voice.start();
    input.heard.next('підкажи');
    const older = output.done;
    input.heard.next('прочитай сторінку');
    older();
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

  it('says that the account is left when the home page has opened, and is not cut by it', async () => {
    let opened!: () => void;
    vi.mocked(router.navigateByUrl).mockReturnValue(
      new Promise((resolve) => (opened = () => resolve(true))),
    );
    voice.start();
    input.heard.next('вийти');
    await new Promise((r) => setTimeout(r));
    expect(output.said).not.toContain('Ви вийшли з акаунта');

    opened();
    await new Promise((r) => setTimeout(r));
    void TestBed.inject(Narrator).say('Головна сторінка.');

    expect(output.said.at(-1)).toBe('Ви вийшли з акаунта.');
  });

  it('logs out only when nothing else was said: a screen reader reads the "Вийти" button aloud', () => {
    voice.start();
    input.heard.next('Вийти кнопка');
    expect(auth.logout).not.toHaveBeenCalled();
    expect(output.said.at(-1)).toContain('скажіть лише «вийти»');

    input.heard.next('Вихід з акаунта.');
    expect(auth.logout).toHaveBeenCalledTimes(1);
  });

  it('goes on listening after "стоп" and passes on the wish to turn everything off', () => {
    const dismissed = vi.fn();
    voice.dismissed.subscribe(dismissed);
    voice.start();
    input.heard.next('стоп');
    expect(voice.active()).toBe(true);
    expect(dismissed).not.toHaveBeenCalled();
    input.heard.next('вимкни асистента');
    expect(dismissed).toHaveBeenCalledTimes(1);
  });

  it('says it did not understand unknown phrases', () => {
    voice.start();
    input.heard.next('яка погода');
    expect(output.said.at(-1)).toBe('Не зрозумів. Скажіть інакше або скажіть «допомога».');
  });

  it('tells who speaks another language how to change it', () => {
    voice.start();
    for (const phrase of ['філ ін зе форм', 'fill in the form', 'Філд нейм', 'press save']) {
      input.heard.next(phrase);
      expect(output.said.at(-1)).toContain('Я слухаю українською');
      input.heard.next('стоп');
    }
    input.heard.next('синій паркан');
    expect(output.said.at(-1)).not.toContain('Я слухаю українською');
  });

  it('takes only "стоп" while it speaks, also before the phrase has ended', () => {
    voice.start();
    void voice.tell('Щоб почути ще раз, скажіть «повтори».');
    output.speaking = true;
    input.unfinished.next('ще раз скажіть');
    expect(output.cancelled).toBe(0);
    input.unfinished.next('ще раз скажіть повтори стоп');
    expect(output.cancelled).toBe(1);
    expect(input.forgotten).toBeGreaterThan(0);
  });

  it('goes on by "далі" said over its voice, but not by its own "далі"', async () => {
    const main = pageWith('');
    main.innerHTML = '<button>Під’єднати пристрій</button>';
    try {
      voice.start();
      await vi.dynamicImportSettled();
      void voice.tell('Щоб іти далі, скажіть «далі».');
      output.speaking = true;
      input.heard.next('далі');
      expect(output.cancelled).toBe(0);
      await output.finish();
      vi.setSystemTime(Date.now() + 60_000);
      void voice.tell('Це довга підказка.');
      output.speaking = true;
      input.heard.next('далі');
      expect(output.cancelled).toBe(1);
      expect(output.said.at(-1)).not.toBe('Це довга підказка.');
    } finally {
      vi.useRealTimers();
      main.remove();
    }
  });

  it('does not stop itself when it says this word', () => {
    voice.start();
    void voice.tell('Щоб я замовк, скажіть «стоп».');
    output.speaking = true;
    input.unfinished.next('щоб я замовк скажіть стоп');
    expect(output.cancelled).toBe(0);
    input.unfinished.next('стоп');
    expect(output.cancelled).toBe(1);
  });

  it('forgets what it has heard of itself when it ends speaking', async () => {
    voice.start();
    void voice.tell('Готово.');
    expect(input.forgotten).toBe(0);
    await output.finish();
    expect(input.forgotten).toBe(1);
  });

  describe('a word said at an awkward moment', () => {
    let main: HTMLElement;
    const pressed = vi.fn();

    beforeEach(async () => {
      pressed.mockClear();
      main = pageWith('');
      main.innerHTML = '<button>Речі вдома</button><button>Весь дім</button>';
      main.querySelectorAll('button')[1].onclick = pressed;
      TestBed.inject(Narrator).set(true);
      voice.start();
      await vi.waitFor(() => {
        input.heard.next('два');
        expect(pressed).toHaveBeenCalled();
      });
      pressed.mockClear();
      await output.finish();
      input.forgotten = 0;
      vi.useFakeTimers();
      vi.setSystemTime(Date.now() + 10_000);
    });
    afterEach(() => {
      vi.useRealTimers();
      main.remove();
    });

    const talk = (waiting = false) => {
      void voice.tell('Кнопка 1: «Речі вдома». Знаходить: сумка, пляшка.');
      output.speaking = true;
      Object.assign(output, { isWaiting: () => waiting });
    };

    it('is taken while the site waits in silence for its next sound', () => {
      talk();
      input.heard.next('два');
      expect(pressed).not.toHaveBeenCalled();
      talk(true);
      input.heard.next('весь дім');
      expect(pressed).toHaveBeenCalledOnce();
    });

    it('is not taken then when it is what the site says itself, or no command', () => {
      talk(true);
      const { length } = output.said;
      input.heard.next('речі вдома');
      input.heard.next('щось шумить');
      expect(output.said).toHaveLength(length);
    });

    it('is taken when it was said before the site began, though it is known later', () => {
      input.unfinished.next('два');
      talk();
      input.heard.next('два');
      expect(pressed).toHaveBeenCalledOnce();
    });

    it('is not waited for when it does not change any more, and does nothing twice', () => {
      input.unfinished.next('два');
      vi.advanceTimersByTime(300);
      expect(pressed).not.toHaveBeenCalled();
      vi.advanceTimersByTime(600);
      expect(pressed).toHaveBeenCalledOnce();
      output.speaking = false;
      input.heard.next('2');
      expect(pressed).toHaveBeenCalledOnce();
    });

    it('is not taken early when more words come', () => {
      input.unfinished.next('два');
      vi.advanceTimersByTime(300);
      input.unfinished.next('два слова про');
      vi.advanceTimersByTime(2_000);
      expect(pressed).not.toHaveBeenCalled();
    });

    it('is not forgotten with what the site has said', () => {
      const narrator = TestBed.inject(Narrator);
      input.unfinished.next('весь');
      narrator.stop();
      expect(input.forgotten).toBe(0);
      talk();
      input.unfinished.next('весь кнопка');
      narrator.stop();
      expect(input.forgotten).toBe(1);
    });
  });

  it('never offers by meaning alone to change how it speaks', async () => {
    const meaning = TestBed.inject(CommandMeaning);
    vi.spyOn(meaning, 'ready', 'get').mockReturnValue(true);
    const find = vi.spyOn(meaning, 'find').mockResolvedValue([]);
    voice.start();
    input.heard.next('увесь будиночок');
    const allowed = find.mock.calls[0][1];
    expect(['narrationOn', 'narrationOff', 'assistantOff', 'help'].map(allowed)).toEqual([
      false,
      false,
      false,
      true,
    ]);
  });

  it('signals readiness only after the last item or an explicit stop', async () => {
    vi.useFakeTimers();
    const tone = vi.fn();
    Object.assign(output, { cue: tone });
    const narrator = TestBed.inject(Narrator);
    try {
      voice.start();
      void narrator.sayParts(['Перший.', 'Другий.']);
      output.done();
      await vi.advanceTimersByTimeAsync(200);
      expect(tone).not.toHaveBeenCalled();
      output.done();
      await vi.advanceTimersByTimeAsync(200);
      expect(tone).toHaveBeenCalledOnce();
      void voice.tell('Довге пояснення.');
      voice.silence();
      await vi.advanceTimersByTimeAsync(200);
      expect(tone).toHaveBeenCalledTimes(2);
      void voice.tell('Стара підказка.');
      output.done();
      await Promise.resolve();
      narrator.stop();
      await vi.advanceTimersByTimeAsync(200);
      expect(tone).toHaveBeenCalledTimes(2);
      narrator.chooseReader(true);
      void voice.tell('Тільки для програми читання.');
      await vi.advanceTimersByTimeAsync(200);
      expect(tone).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('repeats the last words only when it is asked to', async () => {
    voice.start();
    input.heard.next('допомога');
    await output.finish();
    const { length } = output.said;
    input.heard.next('повтори');
    expect(output.said).toHaveLength(length + 1);
    expect(output.said.at(-1)).toBe(output.said.at(-2));
  });

  it('ignores what it hears while it is speaking itself', () => {
    voice.start();
    output.speaking = true;
    input.heard.next('головна');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('opens the device, its settings and the configurations by voice', () => {
    auth.mode.set('user');
    voice.start();
    input.heard.next('мої пристрої');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/device');
    input.heard.next('налаштування пристрою');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/settings');
    input.heard.next('конфігурації');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/configurations');
    expect(output.said.at(-1)).toBe('Відкриваю: Мої конфігурації');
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

    input.heard.next('відкрий мій профіль');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/profile');
    expect(heard).toEqual(['гучність 60', 'відкрий мій профіль']);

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
    TestBed.inject(Narrator).chooseReader(true);
    const main = pageWith('Вітаємо в SensePath');
    voice.start();
    input.heard.next('прочитай сторінку');
    expect(output.said).toEqual([]);
    expect(announced).toEqual(['Вітаємо в SensePath']);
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
      expect(output.said.at(-1)).toContain('Назва. Говоріть.');
    });
    input.heard.next('мої ключі');
    expect(main.querySelector('input')!.value).toBe('Мої ключі');
    input.heard.next('готово');
    expect(voice.active()).toBe(true);
    input.heard.next('натисни зберегти');
    expect(pressed).toHaveBeenCalled();
    main.remove();
  });

  it('asks once for an empty final and leaves the address intact', async () => {
    const main = pageWith('');
    main.innerHTML = '<label>Пошта <input type="email" value="ivan"></label>';
    const field = main.querySelector('input')!;
    voice.start();
    await voice.dictate(field);
    const count = output.said.length;
    input.unrecognized.next();
    input.unrecognized.next();
    expect(output.said.slice(count)).toEqual(['Не розчув. Повторіть, будь ласка.']);
    expect(field.value).toBe('ivan');
    input.heard.next('x');
    input.unrecognized.next();
    expect(output.said.length).toBe(count + 2);
    main.remove();
  });

  it('turns off the microphone of one field when the person goes to another page', async () => {
    const main = pageWith('');
    main.innerHTML = '<label>Назва <input></label>';
    await voice.dictate(main.querySelector('input')!);
    expect(input.listening).toBe(1);

    (router.events as Subject<unknown>).next(new NavigationStart(1, '/other'));

    expect(input.listening).toBe(0);
    expect(voice.dictating()).toBeNull();
    main.remove();
  });

  it('checks an address during dictation and after a keyboard edit without writing the command', async () => {
    const main = pageWith('');
    main.innerHTML = '<label>Пошта <input type="email"></label>';
    const field = main.querySelector('input')!;
    voice.start();
    await voice.dictate(field);
    input.heard.next('олена');
    input.heard.next('повтори');
    expect(output.said.at(-1)).toBe('o, l, e, n, a');
    expect(voice.dictating()).toBe(field);
    input.heard.next('равлик джимейл крапка ком');
    expect(field.value).toBe('olena@gmail.com');
    input.heard.next('закінчити введення');
    expect(output.said.at(-1)).toContain(
      'Записано: o, l, e, n, a, равлик, g, m, a, i, l, крапка, c, o, m.',
    );
    field.value = 'a@b.net';
    input.heard.next('прочитай');
    expect(output.said.at(-1)).toBe('a, равлик, b, крапка, n, e, t');
    expect(field.value).toBe('a@b.net');
    main.remove();
  });

  it('spells the address when the person stops dictation with the microphone button', async () => {
    const main = pageWith('');
    main.innerHTML = '<label>Пошта <input type="email"></label>';
    const field = main.querySelector('input')!;
    await voice.dictate(field);
    input.heard.next('олена');
    await voice.dictate(field);
    expect(output.said.at(-1)).toContain('Записано: o, l, e, n, a.');
    expect(voice.active()).toBe(false);
    main.remove();
  });

  it('signals the start, a changed value and the end of one dictation exactly once', async () => {
    const main = pageWith('');
    main.innerHTML = '<label>Назва <input></label>';
    const field = main.querySelector('input')!;
    const cue = vi.fn();
    Object.assign(output, { cue });
    try {
      await voice.dictate(field);
      expect(cue).not.toHaveBeenCalled();
      await output.finish();
      await vi.waitFor(() => expect(cue).toHaveBeenCalledWith('dictation'));
      input.heard.next('ключі');
      expect(field.value).toBe('Ключі');
      await voice.dictate(field);
      voice.stop();
      expect(cue.mock.calls).toEqual([['dictation'], ['accepted'], ['finished']]);
    } finally {
      main.remove();
    }
  });

  it('does not signal an unavailable button as accepted', async () => {
    const main = pageWith('');
    main.innerHTML = '<label>Назва <input></label><button disabled>Зберегти</button>';
    const cue = vi.fn();
    Object.assign(output, { cue });
    try {
      voice.start();
      await voice.ask(main.querySelector('input')!);
      input.heard.next('натисни зберегти');
      expect(cue).not.toHaveBeenCalledWith('accepted');
      main.querySelector('button')!.disabled = false;
      input.heard.next('натисни зберегти');
      expect(cue).toHaveBeenCalledWith('accepted');
    } finally {
      main.remove();
    }
  });

  it('turns the microphone on for one field and off after it', async () => {
    const main = pageWith('');
    main.innerHTML = '<label>Назва <input></label>';
    const field = main.querySelector('input')!;
    await voice.dictate(field);
    expect(voice.dictating()).toBe(field);
    input.heard.next('ключі');
    input.heard.next('готово');
    expect(field.value).toBe('Ключі');
    expect(voice.active()).toBe(false);
    expect(output.said.at(-1)).toMatch(/^Записано: Ключі\./);

    await voice.dictate(field);
    await voice.dictate(field);
    expect(voice.active()).toBe(false);
    main.remove();
  });

  it('waits for the answer to its question before it turns the microphone of a field off', async () => {
    const main = pageWith('');
    main.innerHTML = '<label>Гучність <input type="number"></label><button>Видалити фото</button>';
    const pressed = vi.fn();
    main.querySelector('button')!.addEventListener('click', pressed);
    const field = main.querySelector('input')!;
    for (const [answer, times] of [
      ['синій паркан', 0],
      ['допомога', 0],
      ['так', 1],
    ] as const) {
      await voice.dictate(field);
      input.heard.next('натисни видалити');
      expect(output.said.at(-1)).toContain('«Видалити фото»');
      expect(voice.active()).toBe(true);
      input.heard.next(answer);
      expect(pressed).toHaveBeenCalledTimes(times);
      expect(voice.active()).toBe(false);
    }
    main.remove();
  });

  it('forgets its question when the person says anything else', async () => {
    const main = pageWith('');
    main.innerHTML = '<button>Видалити фото</button>';
    const pressed = vi.fn();
    main.querySelector('button')!.addEventListener('click', pressed);
    voice.start();
    for (const other of ['допомога', 'як навчити модель', 'стоп']) {
      await vi.waitFor(() => {
        input.heard.next('натисни видалити');
        expect(output.said.at(-1)).toContain('«Видалити фото»');
      });
      output.speaking = other === 'стоп';
      input.heard.next(other);
      output.speaking = false;
      input.heard.next('так');
    }
    expect(pressed).not.toHaveBeenCalled();
    main.remove();
  });

  it('turns the microphone of one field off when «стоп» drops its question', async () => {
    const main = pageWith('');
    main.innerHTML = '<label>Скільки <input type="number"></label><button>Видалити фото</button>';
    await voice.dictate(main.querySelector('input')!);
    input.heard.next('натисни видалити');
    expect(output.said.at(-1)).toContain('«Видалити фото»');
    output.speaking = true;
    input.heard.next('стоп');
    expect(voice.active()).toBe(false);
    expect(input.listening).toBe(0);
    main.remove();
  });

  it('opens a page whose name was heard with a small mistake', () => {
    auth.mode.set('user');
    voice.start();
    input.heard.next('мої пристроі');
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/device');
  });

  it('asks when a phrase is only somewhat like a command', async () => {
    auth.mode.set('user');
    voice.start();
    await offered('плавні предмед');
    expect(output.said.at(-1)).toBe(
      'Ви мали на увазі «власні предмети»? Скажіть «так» або повторіть.',
    );
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    input.heard.next('так');
    expect(router.navigateByUrl).toHaveBeenCalledTimes(1);
    expect(output.said).not.toContain('');
    input.heard.next('так');
    expect(router.navigateByUrl).toHaveBeenCalledTimes(1);
  });

  it('forgets what it has offered after any other phrase, «стоп», dictation or a new start', async () => {
    auth.mode.set('user');
    const main = pageWith('');
    main.innerHTML = '<label>Назва <input></label>';
    const field = main.querySelector('input')!;
    for (const other of [
      () => input.heard.next('допомога'),
      () => input.heard.next('увімкни'),
      () => voice.silence(),
      () => voice.dictate(field),
      () => {
        voice.stop();
        voice.start();
      },
    ]) {
      voice.stop();
      voice.start();
      await offered('плавні предмед');
      await other();
      input.heard.next('так');
    }
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(field.value).toBe('Так');
    main.remove();
  });

  it('never logs out or turns itself off because of a phrase that is only alike', async () => {
    const dismissed = vi.fn();
    voice.dismissed.subscribe(dismissed);
    voice.start();
    await offered('вихі з акаунту');
    expect(auth.logout).not.toHaveBeenCalled();
    expect(output.said.at(-1)).toContain('Ви мали на увазі «вихід з акаунта»?');
    input.heard.next('так');
    expect(auth.logout).toHaveBeenCalledTimes(1);
    input.heard.next('вимкні асистента');
    expect(dismissed).not.toHaveBeenCalled();
  });

  it('does not take a far or a short phrase for a command', () => {
    voice.start();
    for (const other of ['синій паркан', 'яка сьогодні погода', 'сто']) {
      input.heard.next(other);
      expect(output.said.at(-1)).not.toContain('Ви мали на увазі');
    }
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  describe('a phrase none of whose words is a command', () => {
    let main: HTMLElement;

    beforeEach(() => {
      auth.mode.set('user');
      main = pageWith('');
      main.innerHTML = '<label>Назва <input></label>';
    });

    afterEach(() => main.remove());

    /** The model and the part that waits for answers are ready some time after the microphone. */
    async function startWithModel(): Promise<void> {
      voice.start();
      await vi.waitFor(() => {
        expect(TestBed.inject(CommandMeaning).ready).toBe(true);
        input.heard.next('де я');
        expect(output.said.at(-1)).toContain('Сторінка:');
      });
    }

    async function answerTo(phrase: string): Promise<string> {
      const before = output.said.length;
      input.heard.next(phrase);
      await vi.waitFor(() => expect(output.said.length).toBeGreaterThan(before));
      return output.said.at(-1)!;
    }

    it('is asked about by its meaning, and «так» runs the command', async () => {
      vectors.same('внести гривні', 'заплатити гроші');
      await startWithModel();
      expect(await answerTo('Внести гривні')).toBe(
        'Ви мали на увазі «підписка»? Скажіть «так» або повторіть.',
      );
      expect(router.navigateByUrl).not.toHaveBeenCalled();
      input.heard.next('так');
      expect(router.navigateByUrl).toHaveBeenLastCalledWith('/billing');
    });

    it('lets the person choose one of two by its number', async () => {
      vectors.between('щось таке зовсім інше', 'заплатити гроші', 'написати скаргу');
      await startWithModel();
      const question = await answerTo('щось таке зовсім інше');
      expect(question).toMatch(/1: (підписка|підтримка), 2: (підписка|підтримка)\. Скажіть номер/);
      input.heard.next(question.includes('1: підтримка') ? 'перше' : 'друге');
      expect(router.navigateByUrl).toHaveBeenLastCalledWith('/support');
    });

    it('starts the form of the page after a «так»', async () => {
      vectors.same('давай усе впишемо', 'почати заповнення');
      await startWithModel();
      expect(await answerTo('давай усе впишемо')).toContain('«ввести в форму»');
      input.heard.next('так');
      expect(output.said.at(-1)).toContain('Назва. Говоріть.');
    });

    it('is not understood when it is ordinary talk or a page of another mode', async () => {
      vectors.same('скільки буде два плюс три', 'котра година');
      vectors.same('хто чим користується', 'користувачі та ролі');
      await startWithModel();
      expect(await answerTo('скільки буде два плюс три')).toContain('Не зрозумів');
      expect(await answerTo('хто чим користується')).toContain('Не зрозумів');
    });

    it('is forgotten when something else happens before the model has answered', async () => {
      vectors.same('внести гривні', 'заплатити гроші');
      await startWithModel();
      input.heard.next('внести гривні');
      input.heard.next('мої пристрої');
      await new Promise((r) => setTimeout(r));
      expect(output.said.at(-1)).toBe('Відкриваю: Мій пристрій');
      const { length } = output.said;
      input.heard.next('внести гривні');
      voice.stop();
      await new Promise((r) => setTimeout(r));
      expect(output.said).toHaveLength(length);
    });

    it('is forgotten when another page opens, before and after the question', async () => {
      const goesTo = (url: string) =>
        (router.events as Subject<unknown>).next(new NavigationStart(1, url));
      vectors.same('внести гривні', 'заплатити гроші');
      await startWithModel();
      const { length } = output.said;
      input.heard.next('внести гривні');
      goesTo('/new');
      await new Promise((r) => setTimeout(r));
      expect(output.said).toHaveLength(length);
      await answerTo('внести гривні');
      goesTo('/new');
      input.heard.next('так');
      expect(router.navigateByUrl).not.toHaveBeenCalled();
      await answerTo('внести гривні');
      goesTo(`${router.url}?x=2`);
      input.heard.next('так');
      expect(router.navigateByUrl).toHaveBeenLastCalledWith('/billing');
    });

    it('is not compared by meaning while one field is dictated', async () => {
      await voice.dictate(main.querySelector('input')!);
      expect(vectors.asked).toBe(0);
      // The whole assistant takes the open microphone over.
      voice.start();
      expect(vectors.asked).toBe(1);
    });
  });

  it('asks about the microphone before the first dictation too', async () => {
    localStorage.removeItem('sensepath.voiceNotice');
    const main = pageWith('');
    main.innerHTML = '<label>Назва <input></label>';
    const field = main.querySelector('input')!;
    await voice.dictate(field);
    expect(voice.notice()).toBe(true);
    expect(voice.active()).toBe(false);
    expect(announced.at(-1)).toContain('Google');
    voice.silence();
    expect(voice.notice()).toBe(false);

    await voice.dictate(field);
    voice.agree();
    await vi.waitFor(() => expect(voice.dictating()).toBe(field));
    expect(voice.notice()).toBe(false);
    expect(voice.listening()).toBe(false);
    voice.stop();

    // The second press of the same button is an agreement too, and one is enough.
    await voice.dictate(field);
    expect(voice.dictating()).toBe(field);
    // The assistant takes over the microphone of the field.
    voice.start();
    expect(voice.listening()).toBe(true);
    expect(input.listening).toBe(1);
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
    expect(output.said.at(-1)).toContain('Відновити пароль');
    input.heard.next('пакет і модель');
    expect(output.said.at(-1)).toMatch(/^Не зрозумів.*Можливо, ви хотіли запитати/);
  });

  it('takes a command also in the middle of a form, unless it can be an answer', async () => {
    const main = pageWith('');
    main.innerHTML = '<label><input type="checkbox"> Згода</label>';
    voice.start();
    await vi.waitFor(() => {
      input.heard.next('заповни форму');
      expect(output.said.at(-1)).toContain('Згода');
    });
    input.heard.next('так');
    expect(main.querySelector('input')!.checked).toBe(true);
    input.heard.next('борщ');
    expect(output.said.at(-1)).toContain('Скажіть «так» або «ні»');
    input.heard.next('профіль');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/profile');
    main.remove();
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
    expect(output.said.at(-1)).toContain('Звідси можна перейти');
    input.heard.next('що далі');
    await vi.waitFor(() => expect(output.said.at(-1)).toBe('Зберіть пакет.'));
    input.heard.next('відкрий асистента');
    expect(assistant.open).toHaveBeenCalled();
  });

  it('opens the news by voice or says that there is none', () => {
    voice.start();
    input.heard.next('відкрий новину');
    expect(output.said.at(-1)).toBe('Новин немає.');
    news.set([{ path: '/support/t1' }]);
    input.heard.next('відкрий відповідь');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/support/t1');
  });

  it('understands commands as real people are heard', () => {
    auth.mode.set('user');
    voice.start();
    input.heard.next('Перестань мене слухати');
    input.heard.next('Хай пристрій говорить повільніше');
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/settings');
    input.heard.next('видалити аккаунт');
    expect(router.navigateByUrl).toHaveBeenLastCalledWith('/profile/delete');
  });

  it('does not open a page that a long phrase only mentions', async () => {
    auth.mode.set('user');
    voice.start();
    await vi.dynamicImportSettled();
    input.heard.next('Пристрій не бачить мої ключі на столі');
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(output.said.at(-1)).not.toBe('');
  });

  it('writes a dictated text down as it was heard, but takes a command heard wrong', async () => {
    auth.mode.set('user');
    const main = pageWith('');
    main.innerHTML = '<label>Опис <textarea></textarea></label>';
    voice.start();
    await vi.dynamicImportSettled();
    input.heard.next('Вести форму');
    input.heard.next('Натисне мене холод');
    input.heard.next('Закінчити ведення');
    expect(main.querySelector('textarea')!.value).toBe('Натисне мене холод');
    expect(voice.dictating()).toBeNull();
    main.remove();
  });
});
