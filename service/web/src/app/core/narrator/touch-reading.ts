/** What the person did with a finger on the page. */
export interface TouchHandler {
  /** One step through the text and the buttons, forward (1) or back (-1). */
  move(step: 1 | -1): void;
  /** Says what is under the finger, without pressing it. */
  read(element: Element): void;
  /** Presses what was said last. */
  press(): void;
}

/** A finger that has moved less is still a tap. */
const TAP_PX = 12;
const SWIPE_PX = 50;
const SECOND_TAP_MS = 400;
/**
 * No finger is this quick: it is the screen reader of the phone passing on a press, and the page has
 * to answer it as usual.
 */
const FINGER_MS = 20;

/**
 * Reads a page by touch for those who hear the site itself on a phone. The gestures are those of
 * TalkBack and VoiceOver: a swipe to the right goes on, to the left goes back, a tap tells what is
 * there and a double tap presses it. Scrolling up and down and gestures of two fingers stay as they are.
 */
export function readByTouch(document: Document, handler: TouchHandler, signal: AbortSignal): void {
  let start: { x: number; y: number; at: number } | null = null;
  let lastTap = -Infinity;

  document.addEventListener(
    'touchstart',
    (e) => {
      const [finger] = e.touches;
      start =
        e.touches.length === 1 ? { x: finger.clientX, y: finger.clientY, at: e.timeStamp } : null;
    },
    { capture: true, passive: true, signal },
  );
  document.addEventListener(
    'touchend',
    (e) => {
      const [finger] = e.changedTouches;
      if (!start || !finger || e.timeStamp - start.at < FINGER_MS) {
        return;
      }
      const across = finger.clientX - start.x;
      const down = finger.clientY - start.y;
      start = null;
      if (Math.hypot(across, down) < TAP_PX) {
        const isSecond = e.timeStamp - lastTap < SECOND_TAP_MS;
        lastTap = isSecond ? -Infinity : e.timeStamp;
        if (isSecond) {
          handler.press();
        } else {
          handler.read(e.target as Element);
        }
      } else if (Math.abs(across) >= SWIPE_PX && Math.abs(across) > 2 * Math.abs(down)) {
        handler.move(across > 0 ? 1 : -1);
      } else {
        return;
      }
      // Otherwise the browser would press what is under the finger.
      e.preventDefault();
    },
    { capture: true, passive: false, signal },
  );
}
