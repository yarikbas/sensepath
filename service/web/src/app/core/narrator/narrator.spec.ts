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

  it('offers to read the site once, until the person answers', async () => {
    const narrator = create();
    void narrator.invite();
    void narrator.invite();
    await vi.waitFor(() => expect(speech.said.length).toBe(1));
    expect(speech.said[0]).toContain('Alt і латинську O');
    expect(narrator.inviting()).toBe(true);

    narrator.turnOff();
    expect(narrator.inviting()).toBe(false);
    void create().invite();
    await Promise.resolve();
    expect(speech.said.filter((s) => s.includes('латинську O')).length).toBe(1);
  });

  it('remembers that it is on and explains the keys', async () => {
    void create().turnOn();
    await vi.waitFor(() => expect(speech.said.at(-1)).toContain('Alt зі стрілкою вниз'));
    expect(speech.said.at(-1)).toContain('Microsoft');
    expect(create().on()).toBe(true);
  });

  it('keeps silent next to the own screen reader, and again after trying the site voice', () => {
    const narrator = create();
    narrator.useOwnReader();
    expect(narrator.on()).toBe(false);
    expect(narrator.ownReader()).toBe(true);

    void narrator.turnOn();
    expect(narrator.ownReader()).toBe(false);
    narrator.turnOff();
    expect(narrator.ownReader()).toBe(true);
    expect(create().ownReader()).toBe(true);
  });

  it('says in English where to go when there is no Ukrainian voice', async () => {
    speech.voices = false;
    const narrator = create();
    void narrator.turnOn();
    await vi.waitFor(() => expect(narrator.voiceMissing()).toBe(true));
    expect(speech.said.at(-1)).toContain('Microsoft Edge');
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
    vi.setSystemTime(Date.now() + 1500);
    expect(narrator.isEcho('скажіть готово')).toBe(false);
    vi.useRealTimers();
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
});
