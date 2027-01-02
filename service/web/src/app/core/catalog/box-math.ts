import { Box } from './catalog.models';

/** Everything here is in fractions of the photo, 0..1 from its top-left corner. */
export type Rect = Pick<Box, 'x' | 'y' | 'width' | 'height'>;

export interface Point {
  x: number;
  y: number;
}

/** A smaller one is a slip of the finger, not an outline. */
export const MIN_SIDE = 0.01;

export const CORNERS = ['nw', 'ne', 'sw', 'se'] as const;
export type Corner = (typeof CORNERS)[number];

const within = (value: number, min = 0, max = 1): number => Math.min(Math.max(value, min), max);

/** The rectangle between two opposite corners, in whatever direction it was drawn. */
export function rectBetween(a: Point, b: Point): Rect {
  const [left, right] = [within(a.x), within(b.x)].sort((p, q) => p - q);
  const [top, bottom] = [within(a.y), within(b.y)].sort((p, q) => p - q);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export const isBigEnough = (r: Rect): boolean => r.width >= MIN_SIDE && r.height >= MIN_SIDE;

/** The same size elsewhere, never over the edge of the photo. */
export function moved(r: Rect, dx: number, dy: number): Rect {
  return { ...r, x: within(r.x + dx, 0, 1 - r.width), y: within(r.y + dy, 0, 1 - r.height) };
}

/** One corner goes to a new place, the opposite one stays. */
export function stretched(r: Rect, corner: Corner, to: Point): Rect {
  const [right, bottom] = [r.x + r.width, r.y + r.height];
  const west = corner.endsWith('w');
  const north = corner.startsWith('n');
  const x = west ? within(to.x, 0, Math.max(0, right - MIN_SIDE)) : r.x;
  const y = north ? within(to.y, 0, Math.max(0, bottom - MIN_SIDE)) : r.y;
  return {
    x,
    y,
    width: (west ? right : within(to.x, r.x + MIN_SIDE)) - x,
    height: (north ? bottom : within(to.y, r.y + MIN_SIDE)) - y,
  };
}
