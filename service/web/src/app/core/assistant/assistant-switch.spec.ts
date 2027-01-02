import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, TitleStrategy, provideRouter } from '@angular/router';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { fakeAuth } from '../../../testing/auth';
import { translocoTesting } from '../../../testing/i18n';
import { FakeMicrophone, FakeSpeech } from '../../../testing/speech';
import { AuthService } from '../auth/auth.service';
import { TranslatedTitleStrategy } from '../i18n/translated-title.strategy';
import { Narrator } from '../narrator/narrator';
import { SPEECH_INPUT, SPEECH_OUTPUT } from '../voice/speech';
import { VoiceControlService } from '../voice/voice-control.service';
import { Screen } from '../screens/screen';
import { AssistantSwitch, SpeechDetail } from './assistant-switch';

@Component({ template: '' })
class Blank {}

const press = (key: string) => document.dispatchEvent(new KeyboardEvent('keydown', { key }));
const settled = () => new Promise((r) => setTimeout(r));

describe('AssistantSwitch', () => {
  let microphone: FakeMicrophone;
  let speech: FakeSpeech;
  let announced: string[];
  let assistant: AssistantSwitch;
  const auth = fakeAuth('user');
  /** The words of the open screen; explanations are only for the first time. */
  const screen = {
    settled: async () => undefined,
    beginning: vi.fn<() => HTMLElement | null>(() => null),
    controls: () => [],
    opening: (explain: boolean, prompt = () => 'Напишіть.') => [
      [
        `${document.title.split(' — ')[0]}.`,
        screen.beginning() ? prompt() : 'Далі: Enter.',
        explain ? 'Пояснення.' : '',
      ]
        .filter(Boolean)
        .join(' '),
    ],
  };

  /** Opens the site; what was kept in the browser stays. */
  async function open(path = '/', person = auth): Promise<void> {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        provideRouter([
          { path: '', title: 'pages.home', component: Blank },
          { path: 'device', title: 'pages.device', component: Blank },
          { path: 'device', title: 'pages.device', component: Blank },
        ]),
        { provide: AuthService, useValue: person },
        { provide: Screen, useValue: screen },
        { provide: TitleStrategy, useClass: TranslatedTitleStrategy },
        { provide: SPEECH_INPUT, useValue: microphone },
        { provide: SPEECH_OUTPUT, useValue: speech },
        {
          provide: LiveAnnouncer,
          useValue: { announce: async (t: string) => void announced.push(t) },
        },
      ],
    });
    assistant = TestBed.inject(AssistantSwitch);
    await TestBed.inject(Router).navigateByUrl(path);
    await settled();
  }

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    microphone = new FakeMicrophone();
    speech = new FakeSpeech();
    announced = [];
  });

  /** Answers the first question: with the assistant. */
  async function goOn(): Promise<void> {
    assistant.accept();
    await settled();
  }

  /** The whole way to an assistant that listens. */
  async function meet(): Promise<void> {
    await open();
    await goOn();
    await speech.finish();
    await speech.finish();
  }

  it('greets on any page, says what the site is and which keys to press, and waits', async () => {
    await open('/device');
    expect(speech.said).toHaveLength(1);
    expect(speech.said[0]).toMatch(
      /^Вітаємо в системі SensePath! .*з голосовим асистентом, натисніть один\..*доступ до мікрофона.*натисніть два\./,
    );
    expect(assistant.asking()).toBe('welcome');
    expect(assistant.on()).toBe(false);
    expect(TestBed.inject(Narrator).wasSaid('Мій пристрій')).toBe(true);

    await speech.finish();
    await speech.finish();
    expect(assistant.asking()).toBe('welcome');
    expect(speech.said).toHaveLength(1);
    expect(microphone.asked).toBe(0);
  });

  it('greets a guest on every visit, whatever was chosen before', async () => {
    const guest = fakeAuth();
    for (const state of ['on', 'off']) {
      localStorage.setItem('sensepath.assistant', state);
      speech.said = [];
      await open('/', guest);
      expect(assistant.asking()).toBe('welcome');
      expect(speech.said[0]).toMatch(/^Вітаємо/);
    }
    assistant.refuse();
    // Inside the site the same visit goes on: a reload of a form does not ask again.
    await open('/device', guest);
    expect(assistant.asking()).toBeNull();
    await open('/', guest);
    expect(assistant.asking()).toBe('welcome');
  });

  it('greets a guest wherever the visit starts', async () => {
    localStorage.setItem('sensepath.assistant', 'off');
    await open('/device', fakeAuth());
    expect(assistant.asking()).toBe('welcome');
  });

  it('gives the short hint after the page once, even for a returning guest', async () => {
    speech.instant = true;
    await open('/', fakeAuth());
    await goOn();
    expect(speech.said.at(-1)).toContain('«стоп»');
    await open('/', fakeAuth());
    await goOn();
    expect(speech.said.at(-1)).toBe('Головна сторінка. Далі: Enter. Пояснення.');
  });

  it('shows the question without a word to those with their own screen reader', async () => {
    localStorage.setItem('sensepath.ownReader', 'yes');
    await open('/', fakeAuth());
    expect(assistant.asking()).toBe('welcome');
    expect(speech.said).toEqual([]);
    await goOn();
    expect(TestBed.inject(Narrator).ownReader()).toBe(true);
    expect(microphone.listening).toBe(1);
    expect(speech.said).toEqual([]);
    expect(announced.at(-1)).toBe('Я слухаю.');
  });

  it('goes on with the assistant when it is called while the question is open', async () => {
    await open('/', fakeAuth());
    assistant.toggle();
    await settled();
    expect(assistant.on()).toBe(true);
  });

  it('asks for the microphone at once and says meanwhile how to allow it', async () => {
    microphone.requestAccess = () => {
      microphone.asked++;
      return new Promise(() => undefined);
    };
    await open();
    await goOn();
    expect(assistant.asking()).toBeNull();
    expect(microphone.asked).toBe(1);
    expect(speech.said.at(-1)).toMatch(/дозвіл на мікрофон.*F6.*Google/);
  });

  it('keeps the first microphone request when the browser prompt takes focus', async () => {
    microphone.requestAccess = async () => {
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
      return 'granted';
    };
    await open();
    await goOn();
    expect(assistant.on()).toBe(true);
    expect(microphone.listening).toBe(1);
  });

  it('reads the page before the hint and leaves the full rules for a request', async () => {
    await open();
    await goOn();
    expect(assistant.on()).toBe(true);
    expect(microphone.listening).toBe(1);
    expect(speech.said.at(-1)).toBe('Головна сторінка. Далі: Enter. Пояснення.');
    await speech.finish();
    expect(speech.said.at(-1)).toContain('«стоп»');
    expect(speech.said.at(-1)).not.toContain('Escape');
    await speech.finish();
    TestBed.inject(Narrator).repeat();
    expect(speech.said.at(-1)).toBe('Головна сторінка. Далі: Enter. Пояснення.');
  });

  it('is silent for those who need no voice, now and on the next visit', async () => {
    await open();
    assistant.refuse();
    await settled();
    expect(assistant.asking()).toBeNull();
    expect(assistant.on()).toBe(false);
    expect(TestBed.inject(Narrator).mode()).toBe('off');

    await TestBed.inject(Router).navigateByUrl('/device');
    await open();
    press('Tab');
    await settled();
    expect(speech.said).toHaveLength(1);
    expect(microphone.asked).toBe(0);
  });

  it('still reads the site to those who do not give the microphone, also on the next visit', async () => {
    microphone.answer = 'denied';
    await meet();
    expect(assistant.blocked()).toBe(false);
    expect(assistant.on()).toBe(true);
    expect(microphone.listening).toBe(0);
    expect(speech.said.at(-3)).toMatch(/^Мікрофон вимкнено.*номер кнопки/);
    expect(speech.said.at(-2)).toMatch(/^Головна сторінка/);
    expect(speech.said.at(-1)).toContain('натисніть пробіл');

    microphone.known = 'denied';
    speech.said = [];
    await open('/device');
    expect(speech.said[0]).toMatch(/^Мій пристрій\./);
    expect(microphone.listening).toBe(0);
    expect(microphone.asked).toBe(1);
  });

  it('says nothing of the welcome after the answer that has cut it', async () => {
    speech.heard = false;
    speech.instant = true;
    await open();
    press('Enter');
    assistant.readWith(true);
    await settled();
    expect(speech.said).toHaveLength(1);
  });

  it('greets also when the browser remembers a refused microphone', async () => {
    microphone.known = 'denied';
    await open();
    expect(assistant.asking()).toBe('welcome');
  });

  it('asks those it knows only for the microphone, when the browser has forgotten it', async () => {
    localStorage.setItem('sensepath.assistant', 'on');
    await open();
    expect(assistant.asking()).toBe('microphone');
    expect(speech.said[0]).toMatch(/дозвіл на мікрофон/);
    await speech.finish();
    expect(microphone.asked).toBe(1);
    expect(assistant.asking()).toBeNull();
  });

  it('can be turned on later, but only with the microphone', async () => {
    localStorage.setItem('sensepath.assistant', 'off');
    microphone.known = 'denied';
    microphone.answer = 'denied';
    await open();
    assistant.toggle();
    await settled();
    expect(assistant.blocked()).toBe(true);
    expect(assistant.on()).toBe(false);
    expect(speech.said.at(-1)).toContain('ліворуч від адреси сайту');

    microphone.known = 'ask';
    microphone.answer = 'granted';
    assistant.toggle();
    await settled();
    expect(speech.said.at(-2)).toContain('браузер запитує дозвіл на мікрофон');
    expect(assistant.blocked()).toBe(false);
    expect(assistant.on()).toBe(true);
    expect(speech.said.at(-1)).toMatch(/^Головна сторінка/);
  });

  it('goes off with everything at once and says how to turn it on', async () => {
    await meet();
    assistant.toggle();
    expect(assistant.on()).toBe(false);
    expect(microphone.listening).toBe(0);
    expect(TestBed.inject(Narrator).on()).toBe(false);
    expect(speech.said.at(-1)).toContain('Асистента вимкнено');

    TestBed.inject(SpeechDetail).choose(false);
    await speech.finish();
    assistant.toggle();
    await settled();
    await speech.finish();
    expect(speech.said.at(-1)).toBe('Головна сторінка. Далі: Enter.');
  });

  it('turns off by voice', async () => {
    await meet();
    await speech.finish();
    microphone.heard.next('вимкни асистента');
    expect(assistant.on()).toBe(false);
  });

  it('greets those it knows and listens at once', async () => {
    localStorage.setItem('sensepath.assistant', 'on');
    microphone.known = 'granted';
    await open('/device');
    expect(assistant.on()).toBe(true);
    expect(microphone.listening).toBe(1);
    expect(microphone.asked).toBe(0);
    expect(speech.said).toHaveLength(1);
    expect(speech.said[0]).toMatch(/^Мій пристрій\./);
  });

  it('waits for the first key in a browser that keeps new pages silent', async () => {
    speech.heard = false;
    speech.instant = true;
    await open();
    expect(assistant.mute()).toBe(true);
    expect(microphone.asked).toBe(0);
    expect(speech.said).toHaveLength(1);

    // These do not let a page speak.
    press('Escape');
    press('Shift');
    await settled();
    expect(speech.said).toHaveLength(1);

    speech.heard = true;
    speech.instant = false;
    press('Tab');
    await settled();
    expect(speech.said).toHaveLength(2);
    expect(speech.said[1]).toBe(speech.said[0]);
    expect(assistant.mute()).toBe(false);
    expect(microphone.asked).toBe(0);
    expect(assistant.asking()).toBe('welcome');
  });

  it('still greets at the first key after another window took the focus', async () => {
    speech.heard = false;
    speech.instant = true;
    await open();

    window.dispatchEvent(new Event('blur'));
    speech.heard = true;
    speech.instant = false;
    press('Tab');
    await settled();

    expect(speech.said).toHaveLength(2);
    expect(assistant.asking()).toBe('welcome');
  });

  it('asks for the microphone even where no voice works', async () => {
    vi.useFakeTimers();
    speech.heard = false;
    TestBed.resetTestingModule();
    const opening = open();
    await vi.advanceTimersByTimeAsync(10);
    await opening;
    press('Tab');
    await vi.advanceTimersByTimeAsync(3100);
    speech.instant = true;
    assistant.readWith(false);
    await vi.advanceTimersByTimeAsync(10);
    expect(microphone.asked).toBe(1);
    vi.useRealTimers();
  });

  it('stops on Escape and leaves the question on the page', async () => {
    await open();
    assistant.hush();
    await settled();
    expect(assistant.asking()).toBe('welcome');
    expect(microphone.asked).toBe(0);

    void assistant.turnOn();
    await settled();
    await speech.finish();
    expect(assistant.on()).toBe(true);
  });

  it('says nothing after "without the assistant", whatever the browser answers later', async () => {
    localStorage.setItem('sensepath.assistant', 'on');
    await open();
    assistant.refuse();
    await settled();
    expect(microphone.asked).toBe(0);
    expect(speech.said).toHaveLength(1);
    expect(localStorage.getItem('sensepath.assistant')).toBe('off');
  });

  it('keeps silent next to the own screen reader and only listens when asked to', async () => {
    await open();
    assistant.readWith(true);
    await settled();
    expect(assistant.on()).toBe(false);
    expect(speech.said).toHaveLength(1);
    expect(announced.at(-1)).toContain('сайт сам мовчатиме');

    assistant.toggle();
    await settled();
    expect(assistant.on()).toBe(true);
    expect(microphone.listening).toBe(1);
    expect(TestBed.inject(Narrator).on()).toBe(false);
    expect(speech.said).toHaveLength(1);
    expect(announced.at(-1)).toBe('Я слухаю.');

    microphone.known = 'granted';
    await open();
    expect(microphone.listening).toBeGreaterThan(0);
    expect(speech.said).toHaveLength(1);

    assistant.readWith(false);
    expect(TestBed.inject(Narrator).on()).toBe(true);
    assistant.readWith(true);
    expect(assistant.on()).toBe(true);
    expect(TestBed.inject(Narrator).on()).toBe(false);
  });

  it('only speaks where there is no microphone or no recognition', async () => {
    microphone.answer = 'missing';
    await meet();
    expect(assistant.on()).toBe(true);
    expect(microphone.listening).toBe(0);
    expect(speech.said.at(-3)).toMatch(/^Не вдалося знайти мікрофон/);

    localStorage.clear();
    speech.said = [];
    microphone.supported = false;
    await open();
    await goOn();
    expect(speech.said.at(-1)).toContain('Chrome або Edge');
    expect(microphone.asked).toBe(1);
    expect(assistant.on()).toBe(true);
  });

  it('says in English what is missing when there is no Ukrainian voice', async () => {
    speech.voices = false;
    await open();
    expect(speech.said[0]).toContain('could not be loaded');
    expect(speech.langs[0]).toBe('en-US');
    expect(assistant.asking()).toBe('welcome');
  });

  it('describes every new page, but not a change of its address', async () => {
    await meet();
    await speech.finish();
    speech.said = [];
    const router = TestBed.inject(Router);
    const go = async (url: string) => {
      await router.navigateByUrl(url);
      await settled();
      await speech.finish();
      return speech.said.splice(0);
    };
    expect(await go('/device')).toEqual(['Мій пристрій. Далі: Enter. Пояснення.']);
    expect(TestBed.inject(Narrator).wasSaid('Мій пристрій')).toBe(true);
    expect(await go('/device?x=1')).toEqual([]);
    expect(await go('/device?part=list')).toHaveLength(1);
    expect(await go('/device')).toEqual(['Мій пристрій. Далі: Enter. Пояснення.']);
  });

  it('greets by the page those who chose reading without the microphone', async () => {
    localStorage.setItem('sensepath.narration', 'on');
    await open('/device');
    expect(speech.said[0]).toMatch(/^Мій пристрій\./);
    expect(assistant.asking()).toBeNull();
    await speech.finish();
    expect(microphone.asked).toBe(0);
    expect(TestBed.inject(VoiceControlService).active()).toBe(false);
  });

  it('starts with the field and asks to dictate into it', async () => {
    await meet();
    await speech.finish();
    const main = document.createElement('main');
    main.id = 'main-content';
    main.innerHTML = '<label>Код <input></label>';
    document.body.append(main);
    const field = main.querySelector('input')!;
    screen.beginning.mockReturnValue(field);
    speech.said = [];
    await TestBed.inject(Router).navigateByUrl('/device');
    await vi.waitFor(() => expect(speech.said).toHaveLength(1));
    expect(speech.said[0]).toMatch(
      /^Мій пристрій\. Код\. .*«ввести в форму».*«закінчити введення»/,
    );
    expect(document.activeElement).toBe(field);
    expect(TestBed.inject(VoiceControlService).dictating()).toBeNull();
    microphone.heard.next('ввести в форму');
    expect(TestBed.inject(VoiceControlService).dictating()).toBe(field);

    assistant.refuse();
    screen.beginning.mockReturnValue(null);
    main.remove();
  });

  it('tells how to interrupt before the long guide of the first field', async () => {
    const main = document.createElement('main');
    main.id = 'main-content';
    main.innerHTML = '<label>Код <input></label>';
    document.body.append(main);
    sessionStorage.removeItem('sensepath.dictationGuide');
    screen.beginning.mockReturnValue(main.querySelector('input')!);
    try {
      await meet();
      await vi.waitFor(() => expect(speech.said.join(' ')).toContain('«закінчити введення»'));
      const all = speech.said.join(' ');
      expect(all.indexOf('перервати мене')).toBeGreaterThan(-1);
      expect(all.indexOf('перервати мене')).toBeLessThan(all.indexOf('«закінчити введення»'));
    } finally {
      screen.beginning.mockReturnValue(null);
      main.remove();
    }
  });

  describe('in the modes for those who see the screen', () => {
    it('says why it goes silent and comes back with the usual mode', async () => {
      const person = fakeAuth('user', 'helper');
      localStorage.setItem('sensepath.assistant', 'on');
      microphone.known = 'granted';
      await open('/', person);
      expect(assistant.on()).toBe(true);
      await speech.finish();
      speech.said = [];

      person.mode.set('helper');
      TestBed.tick();
      expect(assistant.offered()).toBe(false);
      expect(assistant.on()).toBe(false);
      expect(speech.said).toEqual([
        'У режимі «Помічник» асистент мовчить. Щоб він повернувся, перейдіть у режим «Користувач пристрою».',
      ]);
      assistant.toggle();
      await TestBed.inject(Router).navigateByUrl('/device');
      await settled();
      expect(assistant.on()).toBe(false);
      expect(speech.said).toHaveLength(1);

      person.mode.set('user');
      TestBed.tick();
      await settled();
      expect(assistant.on()).toBe(true);
      expect(speech.said.at(-1)).toMatch(/^Мій пристрій/);
    });

    it('does not start there and asks nothing', async () => {
      for (const state of ['on', null]) {
        localStorage.clear();
        if (state) {
          localStorage.setItem('sensepath.assistant', state);
          localStorage.setItem('sensepath.narration', 'on');
        }
        await open('/', fakeAuth('annotator'));
        expect(assistant.on()).toBe(false);
        expect(assistant.asking()).toBeNull();
        expect(TestBed.inject(Narrator).mode()).toBe('off');
        expect(speech.said).toEqual([]);
      }
    });

    it('leaves the last page of an account alone and greets on the next one', async () => {
      const person = fakeAuth('helper');
      await open('/device', person);

      person.isAuthenticated.set(false);
      person.mode.set(null);
      TestBed.tick();
      await settled();
      expect(assistant.asking()).toBeNull(); // the page says that the account is deleted
      expect(speech.said).toEqual([]);

      await TestBed.inject(Router).navigateByUrl('/');
      await settled();
      expect(assistant.asking()).toBe('welcome');
    });
  });
});
