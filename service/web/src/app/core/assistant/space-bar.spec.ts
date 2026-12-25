import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Narrator } from '../narrator/narrator';
import { AssistantSwitch } from './assistant-switch';
import { SpaceBar } from './space-bar';

describe('SpaceBar', () => {
  const mode = signal<'all' | 'off'>('off');
  const assistant = { toggle: vi.fn() };
  const narrator = { mode, repeat: vi.fn() };
  let page: HTMLElement;

  function key(type: 'keydown' | 'keyup', id: string, init: KeyboardEventInit = {}): boolean {
    const event = new KeyboardEvent(type, { key: ' ', bubbles: true, cancelable: true, ...init });
    page.querySelector(`#${id}`)!.dispatchEvent(event);
    return event.defaultPrevented;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    mode.set('off');
    page = document.createElement('div');
    page.innerHTML = '<button id="b">Далі</button><input id="t" value="мої">';
    document.body.append(page);
    TestBed.configureTestingModule({
      providers: [
        { provide: AssistantSwitch, useValue: assistant },
        { provide: Narrator, useValue: narrator },
      ],
    });
    TestBed.inject(SpaceBar);
  });

  afterEach(() => {
    page.remove();
    vi.useRealTimers();
  });

  it('turns the assistant on or off when it is held for a second, once', () => {
    expect(key('keydown', 'b')).toBe(false);
    vi.advanceTimersByTime(900);
    expect(key('keydown', 'b', { repeat: true })).toBe(true);
    expect(assistant.toggle).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(assistant.toggle).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3000);
    // The button under the focus must not be pressed by the same key.
    expect(key('keyup', 'b')).toBe(true);
    expect(assistant.toggle).toHaveBeenCalledTimes(1);
  });

  it('presses buttons as usual when it is let go earlier', () => {
    key('keydown', 'b');
    vi.advanceTimersByTime(300);
    expect(key('keyup', 'b')).toBe(false);
    vi.advanceTimersByTime(3000);
    expect(assistant.toggle).not.toHaveBeenCalled();
    expect(narrator.repeat).not.toHaveBeenCalled();
  });

  it('says the last words again where the site reads itself', () => {
    mode.set('all');
    expect(key('keydown', 'b')).toBe(true);
    expect(narrator.repeat).not.toHaveBeenCalled();
    expect(key('keyup', 'b')).toBe(true);
    expect(narrator.repeat).toHaveBeenCalledTimes(1);
  });

  it('writes a space in a field, but not when it is held', () => {
    mode.set('all');
    const field = page.querySelector('input')!;
    expect(key('keydown', 't')).toBe(false);
    field.value += ' ';
    expect(key('keyup', 't')).toBe(false);
    expect([field.value, narrator.repeat.mock.calls.length]).toEqual(['мої ', 0]);
    key('keydown', 't');
    field.value += ' ';
    vi.advanceTimersByTime(1000);
    expect(field.value).toBe('мої ');
    expect(assistant.toggle).toHaveBeenCalledTimes(1);
  });

  it('is forgotten when another key is pressed with it or the window is left', () => {
    key('keydown', 'b');
    key('keydown', 'b', { key: 'a' });
    key('keydown', 'b', { ctrlKey: true });
    key('keydown', 'b');
    window.dispatchEvent(new Event('blur'));
    vi.advanceTimersByTime(3000);
    expect(assistant.toggle).not.toHaveBeenCalled();
  });
});
