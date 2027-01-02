import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { VoiceControlService } from '../voice/voice-control.service';
import type { TextField } from './fields';
import { SOUND_RECORDER } from './sound-recorder';
import { SpokenNote } from './spoken-note';

describe('SpokenNote', () => {
  const dictating = signal<TextField | null>(null);
  const field = document.createElement('textarea');
  const recorder = { supported: true, record: vi.fn(), pause: vi.fn(), finish: vi.fn() };
  let note: SpokenNote;

  beforeEach(() => {
    vi.resetAllMocks();
    recorder.supported = true;
    recorder.finish.mockResolvedValue(null);
    dictating.set(null);
    TestBed.configureTestingModule({
      providers: [
        { provide: VoiceControlService, useValue: { dictating } },
        { provide: SOUND_RECORDER, useValue: recorder },
      ],
    });
    note = TestBed.runInInjectionContext(() => new SpokenNote(signal(field)));
    TestBed.tick();
  });

  const dictate = (into: TextField | null) => {
    dictating.set(into);
    TestBed.tick();
  };

  it('records only while the person dictates into the field', async () => {
    dictate(document.createElement('input'));
    expect(recorder.record).not.toHaveBeenCalled();
    expect(note.recorded()).toBe(false);
    dictate(field);
    expect(recorder.record).toHaveBeenCalledTimes(1);
    expect(note.recorded()).toBe(true);
    recorder.pause.mockClear();
    dictate(null);
    expect(recorder.pause).toHaveBeenCalledTimes(1);

    const sound = new Blob(['sound']);
    recorder.finish.mockResolvedValue(sound);
    expect(await note.take()).toBe(sound);
    expect(note.recorded()).toBe(false);
  });

  it('leaves the sound out when the person does not want it or it is too big', async () => {
    dictate(field);
    recorder.finish.mockResolvedValue(new Blob(['sound']));
    note.keep.set(false);
    expect(await note.take()).toBeNull();
    expect(note.keep()).toBe(true);
    recorder.finish.mockResolvedValue(new Blob([new Uint8Array(2 * 1024 * 1024 + 1)]));
    expect(await note.take()).toBe('tooLong');
  });

  it('offers nothing where the browser cannot record, and lets go with the page', () => {
    recorder.supported = false;
    dictate(field);
    expect(note.recorded()).toBe(false);
    expect(recorder.record).not.toHaveBeenCalled();
    TestBed.resetTestingModule();
    expect(recorder.finish).toHaveBeenCalled();
  });
});
