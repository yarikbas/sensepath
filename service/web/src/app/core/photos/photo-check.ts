import { InjectionToken } from '@angular/core';

/** What a person who does not see the photo should know about it. */
export type PhotoFlaw = 'Dark' | 'Blurry';

/** Port: looks at a photo before it is sent. Null: nothing wrong. `Unreadable`: nobody could open it. */
export interface PhotoCheck {
  check(photo: Blob): Promise<PhotoFlaw | 'Unreadable' | null>;
}

export const PHOTO_CHECK = new InjectionToken<PhotoCheck>('PHOTO_CHECK');

/** The longer side of the picture that is measured; both limits below belong to this size. */
export const CHECKED_SIDE = 320;

/**
 * Chosen on the 414 photos of the ready-made dataset: at most 1 of 100 is this dark, and all of
 * them are when only 15 % of the light is left.
 */
const DARK_BELOW = 40;
/** The least sharp of those photos has 245; blurred by 0.6 % of their side, 99 of 100 have under 67. */
const SHARP_FROM = 100;
const TILES = 4;

/** `grey` holds the brightness of every pixel, 0–255, row by row. */
export function flawOf(grey: Uint8Array, width: number, height: number): PhotoFlaw | null {
  const mean = grey.reduce((sum, v) => sum + v, 0) / grey.length;
  if (mean < DARK_BELOW) {
    return 'Dark';
  }
  return sharpness(grey, width, height) < SHARP_FROM ? 'Blurry' : null;
}

/**
 * How strong the edges are (variance of the Laplacian) in the sharpest part of the picture: only
 * the thing has to be sharp, not the table behind it.
 */
function sharpness(grey: Uint8Array, width: number, height: number): number {
  let best = 0;
  for (let row = 0; row < TILES; row++) {
    for (let column = 0; column < TILES; column++) {
      let count = 0;
      let sum = 0;
      let squares = 0;
      const bottom = Math.min(height - 1, Math.floor(((row + 1) * height) / TILES));
      const right = Math.min(width - 1, Math.floor(((column + 1) * width) / TILES));
      for (let y = Math.max(1, Math.floor((row * height) / TILES)); y < bottom; y++) {
        for (let x = Math.max(1, Math.floor((column * width) / TILES)); x < right; x++) {
          const i = y * width + x;
          const edge = 4 * grey[i] - grey[i - 1] - grey[i + 1] - grey[i - width] - grey[i + width];
          count++;
          sum += edge;
          squares += edge * edge;
        }
      }
      if (count > 0) {
        best = Math.max(best, squares / count - (sum / count) ** 2);
      }
    }
  }
  return best;
}
