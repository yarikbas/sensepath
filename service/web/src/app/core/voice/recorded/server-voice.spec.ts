import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from '../../auth/auth.service';
import { ServerVoice } from './server-voice';

describe('ServerVoice', () => {
  const accessToken = signal<string | null>('token');
  let backend: HttpTestingController;
  let voice: ServerVoice;

  beforeEach(() => {
    vi.useFakeTimers();
    accessToken.set('token');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { accessToken } },
      ],
    });
    backend = TestBed.inject(HttpTestingController);
    voice = TestBed.inject(ServerVoice);
  });

  afterEach(() => {
    backend.verify();
    vi.useRealTimers();
  });

  it('gets the sound of the words', async () => {
    const sound = voice.say('Ключі');
    const { request, flush } = open();
    expect(request.body).toEqual({ text: 'Ключі' });
    flush(new ArrayBuffer(5));
    expect((await sound)?.byteLength).toBe(5);
  });

  it('asks for nothing while nobody is signed in', async () => {
    accessToken.set(null);
    expect(await voice.say('Ключі')).toBeNull();
  });

  it('lets a server that is ill rest for a minute, so that every phrase does not wait for it', async () => {
    const first = voice.say('Ключі');
    open().fail(502);
    expect(await first).toBeNull();
    vi.advanceTimersByTime(50_000);
    expect(await voice.say('Чашка')).toBeNull();
    vi.advanceTimersByTime(11_000);
    const later = voice.say('Чашка');
    open().flush(new ArrayBuffer(1));
    expect(await later).not.toBeNull();
  });

  it('asks a voice that is only being loaded again soon', async () => {
    const first = voice.say('Ключі');
    open().fail(503);
    await first;
    vi.advanceTimersByTime(11_000);
    const later = voice.say('Чашка');
    open().flush(new ArrayBuffer(1));
    expect(await later).not.toBeNull();
  });

  it.each([400, 429])('goes on after words that cannot be said now (%i)', async (status) => {
    const first = voice.say('…');
    open().fail(status);
    expect(await first).toBeNull();
    const next = voice.say('Чашка');
    open().flush(new ArrayBuffer(1));
    expect(await next).not.toBeNull();
  });

  it('does not wait for long', async () => {
    const sound = voice.say('Ключі');
    const { isCancelled } = open();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(await sound).toBeNull();
    expect(isCancelled()).toBe(true);
  });

  it('tries again after one slow answer, and rests only when the next one is slow too', async () => {
    const first = voice.say('Ключі');
    open();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(await first).toBeNull();

    const second = voice.say('Чашка');
    open();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(await second).toBeNull();

    expect(await voice.say('Сумка')).toBeNull();
  });

  function open() {
    const call = backend.expectOne('/api/speech/say');
    return {
      request: call.request,
      flush: (sound: ArrayBuffer) => call.flush(sound),
      fail: (status: number) => call.flush(new ArrayBuffer(0), { status, statusText: 'x' }),
      isCancelled: () => call.cancelled,
    };
  }
});
