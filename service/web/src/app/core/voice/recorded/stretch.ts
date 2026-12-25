/** Windows of 30 ms joined every 15 ms: short enough for syllables, long enough for a low voice. */
const WINDOW_S = 0.03;
/** How far from its place a window may be taken so that the waves meet without a click. */
const SEARCH_S = 0.006;

/**
 * The same speech said `speed` times faster and just as low (WSOLA). Playing a recording faster would
 * also make the voice higher, and at a double speed nobody would like it.
 */
export function stretched(sound: Float32Array, rate: number, speed: number): Float32Array<ArrayBuffer> {
  const hop = Math.round((WINDOW_S * rate) / 2);
  const size = 2 * hop;
  const search = Math.round(SEARCH_S * rate);
  if (speed === 1 || sound.length < 2 * size + search) {
    return Float32Array.from(sound);
  }
  const window = Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * i) / hop));
  const count = Math.floor((sound.length - size - search) / (hop * speed)) + 1;
  const result = new Float32Array((count + 1) * hop);

  let taken = 0;
  for (let n = 0; n < count; n++) {
    if (n > 0) {
      taken = closest(sound, taken + hop, Math.round(n * hop * speed), search, hop);
    }
    for (let i = 0; i < size; i++) {
      // Nothing comes before the first window, so its beginning is taken as it is.
      const share = n === 0 && i < hop ? 1 : window[i];
      result[n * hop + i] += share * (sound[taken + i] ?? 0);
    }
  }
  return result;
}

/** The place near `around` that sounds most like what would come next at `next`. */
function closest(sound: Float32Array, next: number, around: number, search: number, size: number) {
  let best = around;
  let most = -Infinity;
  for (let at = Math.max(0, around - search); at <= around + search; at += 2) {
    let alike = 0;
    let energy = 1e-9;
    for (let i = 0; i < size; i += 4) {
      const value = sound[at + i] ?? 0;
      alike += value * (sound[next + i] ?? 0);
      energy += value * value;
    }
    const score = alike / Math.sqrt(energy);
    if (score > most) {
      most = score;
      best = at;
    }
  }
  return best;
}
