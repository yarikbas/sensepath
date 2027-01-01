import uk from '../../../../public/i18n/uk.json';
import { TestBed } from '@angular/core/testing';
import { FakeSpeech } from '../../../testing/speech';
import { translocoTesting } from '../../../testing/i18n';
import { SPEECH_OUTPUT } from '../voice/speech';
import { Narrator } from './narrator';

describe('Narrator', () => {
  let speech: FakeSpeech;

  function create(): Narrator {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [{ provide: SPEECH_OUTPUT, useValue: speech }],
    });
    return TestBed.inject(Narrator);
  }

  beforeEach(() => {
    localStorage.clear();
    speech = new FakeSpeech();
  });

  it('pauses in hidden tabs', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await create().say('hidden');
    vi.restoreAllMocks();
    expect(speech.said).not.toContain('hidden');
  });

  it('goes on reading when the focus leaves for a prompt or another window', () => {
    const narrator = create();
    void narrator.say('Дозвольте мікрофон.');

    window.dispatchEvent(new Event('blur'));

    expect(narrator.speaking).toBe(true);
  });

  it('remembers reading alone, but not reading as a part of the assistant', async () => {
    void create().turnOn();
    await vi.waitFor(() => expect(speech.said.at(-1)).toContain('Я читатиму вголос назви кнопок'));
    const narrator = create();
    expect(narrator.on()).toBe(true);
    narrator.set(false);
    expect(narrator.on()).toBe(false);
    expect(create().on()).toBe(false);
    narrator.set(true);
    expect(narrator.on()).toBe(true);
    expect(create().on()).toBe(false);
  });

  it('keeps silent next to the own screen reader, and again after trying the site voice', () => {
    const narrator = create();
    narrator.chooseReader(true);
    expect(narrator.on()).toBe(false);
    expect(narrator.ownReader()).toBe(true);

    void narrator.turnOn();
    expect(narrator.ownReader()).toBe(false);
    narrator.turnOff();
    expect(narrator.ownReader()).toBe(true);
    expect(create().ownReader()).toBe(true);

    narrator.chooseReader(false);
    expect(create().hasOwnReader()).toBe(false);
  });

  it('says in English what to do when there is no Ukrainian voice', async () => {
    speech.voices = false;
    const narrator = create();
    void narrator.turnOn();
    await vi.waitFor(() => expect(narrator.voiceMissing()).toBe(true));
    expect(speech.said.at(-1)).toContain('could not be loaded');
    expect(speech.langs.at(-1)).toBe('en-US');
  });

  it('looks for the voice again after a reload', async () => {
    speech.voices = false;
    localStorage.setItem('sensepath.narration', 'on');
    const narrator = create();
    await vi.waitFor(() => expect(narrator.voiceMissing()).toBe(true));
  });

  it('reads waiting phrases in turn and drops them for an urgent one', async () => {
    const narrator = create();
    void narrator.say('один');
    void narrator.say('два', { wait: true });
    expect(speech.said).toEqual(['один']);
    await speech.finish();
    expect(speech.said).toEqual(['один', 'два']);

    const dropped = narrator.say('три', { wait: true });
    void narrator.say('чотири');
    await dropped;
    await speech.finish();
    expect(speech.said).toEqual(['один', 'два', 'чотири']);
  });

  it('lets the voice prepare the next two phrases while it says this one', async () => {
    const prepared: string[] = [];
    Object.assign(speech, { prepare: async (text: string) => void prepared.push(text) });
    const narrator = create();
    void narrator.sayParts(['один', 'два', 'три', 'чотири']);
    expect(prepared).toEqual(['два', 'три']);
    await speech.finish();
    expect(prepared).toContain('чотири');
  });

  it('says a firm phrase to its end, whatever comes after it', async () => {
    const narrator = create();
    let ended = false;
    void narrator.say('вітаю', { firm: true }).then(() => (ended = true));
    void narrator.say('кнопка');
    void narrator.say('поле');
    await Promise.resolve();
    expect(ended).toBe(false);
    await speech.finish();
    expect(ended).toBe(true);
    expect(speech.said).toEqual(['вітаю', 'поле']);

    void narrator.say('вітаю', { firm: true });
    narrator.stop();
    void narrator.say('кнопка');
    expect(speech.said.at(-1)).toBe('кнопка');
  });

  it('keeps only the newest of the waiting messages of one place', async () => {
    const narrator = create();
    void narrator.say('кнопка');
    void narrator.say('1 з 3', { wait: true, key: 'status' });
    void narrator.say('2 з 3', { wait: true, key: 'status' });
    await speech.finish();
    await speech.finish();
    expect(speech.said).toEqual(['кнопка', '2 з 3']);
  });

  it('knows its own voice coming back through the microphone', async () => {
    const narrator = create();
    void narrator.say('Назва. Диктуйте. Щоб закінчити, скажіть «готово».');
    await speech.finish();
    expect(narrator.isEcho('назва диктуйте щоб закінчити')).toBe(true);
    expect(narrator.isEcho('скажіть готово')).toBe(true);
    // Two words from the middle are more likely an answer: an option just listed.
    expect(narrator.isEcho('назва диктуйте')).toBe(false);
    expect(narrator.isEcho('готово')).toBe(false);
    expect(narrator.isEcho('мої ключі')).toBe(false);
    vi.setSystemTime(Date.now() + 3000);
    expect(narrator.isEcho('скажіть готово')).toBe(false);
    vi.useRealTimers();
  });

  // A quick person says them at once, and at the end of a text they pass for an echo.
  it('never ends a text with the words it asks the person to say', () => {
    const texts = (part: unknown): string[] =>
      typeof part === 'string' ? [part] : Object.values(part as object).flatMap(texts);
    const asks = /скажіть([^«».]|«[^»]*»)*«[^» ]+ [^»]*»\.?$/i;
    expect('Далі скажіть «натисни зберегти».').toMatch(asks);
    expect(texts(uk).filter((text) => asks.test(text))).toEqual([]);
  });

  it('knows for a while what the page is about to announce', () => {
    const narrator = create();
    narrator.willBeAnnounced('Моя  модель');
    narrator.willBeAnnounced('Збережено');
    expect(narrator.wasSaid('Моя модель')).toBe(true);
    expect(narrator.wasSaid('Моя модель')).toBe(false);
    vi.setSystemTime(Date.now() + 6000);
    expect(narrator.wasSaid('Збережено')).toBe(false);
    vi.useRealTimers();
  });

  it('accepts the requested command after the prompt, but still filters its echo', async () => {
    const narrator = create();
    void narrator.say('Скажіть «натисни Надіслати голосовий пароль» або натисніть Enter.');
    await speech.finish();
    const command = 'натисни надіслати голосовий пароль';
    expect(narrator.isEcho(command)).toBe(true);
    vi.setSystemTime(Date.now() + 800);
    try {
      expect(narrator.isEcho(command)).toBe(false);
      expect(narrator.isEcho('або натисніть enter')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops at once', async () => {
    const narrator = create();
    void narrator.say('один');
    void narrator.say('два', { wait: true });
    narrator.stop();
    await speech.finish();
    expect(speech.said).toEqual(['один']);
    expect(speech.cancelled).toBe(1);
  });

  it('repeats the last words with everything that was joined to them', async () => {
    const narrator = create();
    speech.instant = true;
    void narrator.say('нуль');
    void narrator.say('один');
    await narrator.say('два', { wait: true });
    speech.said = [];
    narrator.repeat();
    await new Promise((r) => setTimeout(r));
    expect(speech.said).toEqual(['один', 'два']);
  });

  it('repeats the answer to the last command without what was said before it', async () => {
    const narrator = create();
    speech.instant = true;
    await narrator.say('один');
    narrator.noteCommand();
    await narrator.say('два', { wait: true });
    await narrator.say('три', { wait: true });
    speech.said = [];
    narrator.repeat();
    await new Promise((r) => setTimeout(r));
    expect(speech.said).toEqual(['два', 'три']);
  });

  it('resumes at the interrupted item and skips the first-use hint', async () => {
    const narrator = create();
    void narrator.sayParts(['Речі.', 'Ключі.', 'Чашка.']);
    void narrator.say('Підказка.', { wait: true, once: true });
    await speech.finish();
    narrator.stop(true);
    speech.said = [];
    narrator.repeat();
    await speech.finish();
    await speech.finish();
    expect(speech.said).toEqual(['Ключі.', 'Чашка.']);
  });

  it('takes the name of the last option for an answer', async () => {
    const narrator = create();
    void narrator.say('2. Додати свій предмет.');
    await speech.finish();
    vi.setSystemTime(Date.now() + 800);
    try {
      expect(narrator.isEcho('додати свій предмет')).toBe(false);
      expect(narrator.isEcho('свій предмет')).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('takes the words of the question it has just offered for an answer', async () => {
    const narrator = create();
    void narrator.say('Можливо, ви хотіли запитати: Як зареєструватися? Як видалити акаунт?');
    await speech.finish();
    expect(narrator.isEcho('видалити акаунт')).toBe(true);
    vi.setSystemTime(Date.now() + 800);
    try {
      expect(narrator.isEcho('видалити акаунт')).toBe(false);
      expect(narrator.isEcho('як видалити акаунт')).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
