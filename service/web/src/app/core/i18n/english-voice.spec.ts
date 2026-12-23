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
    expect(router.navigateByUrl).toHaveBeenCalledWith('/devices');
    expect(output.said.at(-1)).toBe('Opening: My devices');
  });

  it('fills in a form', async () => {
    const pressed = vi.fn();
    main.querySelector('button')!.addEventListener('click', pressed);
    // The part that knows the fields is loaded after the start.
    await vi.waitFor(() => expect(say('fill in the form')).toContain('Name. Dictate.'));
    expect(say('olena')).toBe('Written: Olena.');
    say('next');
    expect(say('olena at gmail dot com')).toBe('Written: olena@gmail.com.');
    say('press save');
    expect(pressed).toHaveBeenCalledTimes(1);
  });

  it('answers questions', () => {
    expect(say('how do I pair a device')).toContain('press “Get a code”');
    expect(say('more about community models')).toContain('Ready models');
  });
});
