import { readByTouch } from './touch-reading';

describe('readByTouch', () => {
  const handler = { move: vi.fn(), read: vi.fn(), press: vi.fn() };
  let end: AbortController;
  let button: HTMLButtonElement;
  let now: number;

  /** jsdom has no fingers, so an event gets them by hand. */
  function touch(type: string, fingers: { x: number; y: number }[], at: number): Event {
    const touches = fingers.map(({ x, y }) => ({ clientX: x, clientY: y }));
    const event = new Event(type, { bubbles: true, cancelable: true });
    const values = { touches: type === 'touchend' ? [] : touches, changedTouches: touches };
    for (const [name, value] of Object.entries({ ...values, timeStamp: at })) {
      Object.defineProperty(event, name, { value });
    }
    button.dispatchEvent(event);
    return event;
  }
  function gesture(dx: number, dy: number, lasts = 80): boolean {
    touch('touchstart', [{ x: 200, y: 200 }], now);
    now += lasts;
    const prevented = touch('touchend', [{ x: 200 + dx, y: 200 + dy }], now).defaultPrevented;
    now += 100;
    return prevented;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    now = 1000;
    end = new AbortController();
    button = document.body.appendChild(document.createElement('button'));
    readByTouch(document, handler, end.signal);
  });
  afterEach(() => {
    end.abort();
    button.remove();
  });

  it('goes on and back with a swipe, without pressing anything', () => {
    expect(gesture(120, 10)).toBe(true);
    expect(gesture(-120, -10)).toBe(true);
    expect(handler.move.mock.calls).toEqual([[1], [-1]]);
  });

  it('says what is under the finger and presses it only with the second tap', () => {
    expect(gesture(2, 3)).toBe(true);
    expect(handler.read).toHaveBeenCalledWith(button);
    expect(handler.press).not.toHaveBeenCalled();
    expect(gesture(0, 0)).toBe(true);
    expect(handler.press).toHaveBeenCalledTimes(1);
    expect(handler.read).toHaveBeenCalledTimes(1);
  });

  it('takes two slow taps for two taps', () => {
    gesture(0, 0);
    now += 1000;
    gesture(0, 0);
    expect(handler.read).toHaveBeenCalledTimes(2);
    expect(handler.press).not.toHaveBeenCalled();
  });

  it('leaves scrolling, two fingers and presses of a screen reader to the browser', () => {
    expect(gesture(10, 150)).toBe(false);
    expect(gesture(0, 0, 3)).toBe(false);
    touch('touchstart', [{ x: 1, y: 1 }, { x: 9, y: 9 }], now); // prettier-ignore
    expect(touch('touchend', [{ x: 1, y: 1 }], now + 80).defaultPrevented).toBe(false);
    expect(handler.read).not.toHaveBeenCalled();
    expect(handler.move).not.toHaveBeenCalled();
  });

  it('ends together with reading aloud', () => {
    end.abort();
    expect(gesture(120, 0)).toBe(false);
  });
});
