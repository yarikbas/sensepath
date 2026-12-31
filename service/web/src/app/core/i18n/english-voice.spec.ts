import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { fakeAuth } from '../../../testing/auth';
import { translocoTesting } from '../../../testing/i18n';
import { FakeMicrophone, FakeSpeech } from '../../../testing/speech';
import { AuthService } from '../auth/auth.service';
import { SPEECH_INPUT, SPEECH_OUTPUT } from '../voice/speech';
import { VoiceControlService } from '../voice/voice-control.service';

/** The voice control has no Ukrainian of its own: with the English texts it is an English one. */
describe('voice control in English', () => {
  let input: FakeMicrophone;
  let output: FakeSpeech;
  let main: HTMLElement;
  let router: Router;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('sensepath.voiceNotice', 'seen');
    input = new FakeMicrophone();
    output = new FakeSpeech();
    TestBed.configureTestingModule({
      imports: [translocoTesting('en')],
      providers: [
        provideRouter([]),
        { provide: SPEECH_INPUT, useValue: input },
        { provide: SPEECH_OUTPUT, useValue: output },
        { provide: AuthService, useValue: fakeAuth('user') },
        { provide: LiveAnnouncer, useValue: { announce: async () => undefined } },
      ],
    });
    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    main = document.createElement('main');
    main.id = 'main-content';
    main.innerHTML = `<label>Name <input type="text"></label>
      <label>Email <input type="email"></label><button type="button">Save</button>`;
    document.body.append(main);
    TestBed.inject(VoiceControlService).start();
  });

  afterEach(() => {
    main.remove();
    localStorage.clear();
  });

  const say = (phrase: string) => {
    input.heard.next(phrase);
    return output.said.at(-1);
  };

  it('listens and speaks English', () => {
    expect(input.lang).toBe('en-US');
    say('my devices');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/device');
    expect(output.said.at(-1)).toBe('Opening: My device');
  });

  it('fills in a form', async () => {
    const pressed = vi.fn();
    main.querySelector('button')!.addEventListener('click', pressed);
    // The part that knows the fields is loaded after the start.
    await vi.waitFor(() => expect(say('fill in the form')).toContain('Name. Speak.'));
    // It writes without a word and reads what is written once, at the end.
    expect(say('olena')).toContain('Name. Speak.');
    expect(say('finish writing')).toContain('Written: Olena.');
    say('next');
    say('fill in the form');
    say('olena at gmail dot com');
    expect(say('finish writing')).toContain(
      'Written: o, l, e, n, a, at, g, m, a, i, l, dot, c, o, m.',
    );
    expect(say('replace the first letter o with a')).toContain('Written: a, l, e, n, a, at');
    expect(main.querySelector<HTMLInputElement>('input[type=email]')!.value).toBe(
      'alena@gmail.com',
    );
    expect(say('spell')).toMatch(/^a, l, e/);
    say('press save');
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it('takes a command said politely or heard not quite right', async () => {
    await vi.waitFor(() => expect(say('fill in the form')).toContain('Name. Speak.'));
    const again = [
      'please fill in the form',
      'Can you please fill in the form?',
      'I want to fill in the form',
      'feel in the form',
      'filling the form',
      'full in the form',
      'fill in this form',
      'okay feel in the form please',
    ];
    for (const phrase of again) {
      say('done');
      expect([phrase, say(phrase)]).toEqual([phrase, expect.stringContaining('Name. Speak.')]);
    }
    for (const phrase of [
      'filled email',
      'feel email',
      'please field email',
      'field email please',
    ]) {
      say('done');
      expect([phrase, say(phrase)]).toEqual([phrase, expect.stringContaining('Email. Speak.')]);
    }
  });

  it('presses a button asked for politely, and one named like a polite word', async () => {
    main.innerHTML += '<button type="button">OK</button>';
    const pressed: string[] = [];
    main.addEventListener('click', (e) => pressed.push((e.target as Element).textContent!));
    await vi.waitFor(() => expect(say('press ok')).toBe('OK.'));
    say('press save please');
    say('fill in the form');
    say('please press save');
    expect(pressed.slice(-3)).toEqual(['OK', 'Save', 'Save']);
  });

  it('does not take other words for a command', async () => {
    await vi.waitFor(() => expect(say('fill in the form')).toContain('Name. Speak.'));
    say('done');
    for (const phrase of [
      'feel good',
      'follow the farm road',
      'thank you please',
      'what is the weather',
    ]) {
      expect([phrase, say(phrase)]).toEqual([
        phrase,
        expect.stringContaining('first say “fill in the form”'),
      ]);
    }
    expect(document.activeElement).not.toBe(main.querySelector('[type=email]'));
  });

  it('offers a language hint when the browser returns Ukrainian', () => {
    expect(say('українська')).toContain('I listen in English');
  });

  it('offers a retry after two misses without assuming the language is wrong', () => {
    expect(say('zebra')).not.toContain('I listen in English');
    expect(say('zebra')).toContain('ready');
    say('my devices');
    expect(say('zebra')).not.toContain('ready');
  });

  it('answers questions', () => {
    expect(say('how do I pair a device')).toContain('press its middle button');
    expect(say('more about ready models')).toContain('sets of things');
  });
});
