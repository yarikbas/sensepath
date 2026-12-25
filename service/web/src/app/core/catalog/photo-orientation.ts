import { ArchivedBox } from './dataset-archive';

interface Jpeg {
  width: number;
  height: number;
  /** How the camera was held, EXIF 1–8; 1 is upright. */
  orientation: number;
}

/**
 * The site turns every photo upright, but some tools draw boxes on the pixels as they are stored. Their boxes are turned
 * together with the photo. `drawnOn`: the size the tool gives; when it is already that of the upright photo, or when both
 * are the same (a photo upside down), the boxes stay: what people draw on is shown upright.
 */
export async function uprightBoxes(
  boxes: ArchivedBox[],
  photo: Blob,
  drawnOn: { width: number; height: number },
): Promise<ArchivedBox[]> {
  // The header may hold a preview of the photo; no part of it is larger than 64 KB.
  const jpeg = boxes.length > 0 ? readJpeg(await photo.slice(0, 512 * 1024).arrayBuffer()) : null;
  const drawnAsStored =
    jpeg &&
    jpeg.width !== jpeg.height &&
    Math.sign(jpeg.width - jpeg.height) === Math.sign(drawnOn.width - drawnOn.height);
  if (!drawnAsStored || jpeg.orientation < 5) {
    return boxes;
  }
  // The sides change places; for some orientations they are also counted from the other end.
  const flipX = jpeg.orientation === 6 || jpeg.orientation === 7;
  const flipY = jpeg.orientation === 7 || jpeg.orientation === 8;
  return boxes.map(({ classKey, x, y, width, height }) => ({
    classKey,
    x: flipX ? 1 - y - height : y,
    y: flipY ? 1 - x - width : x,
    width: height,
    height: width,
  }));
}

/** Size and orientation from the header of a JPEG; null for anything else. */
function readJpeg(bytes: ArrayBuffer): Jpeg | null {
  const view = new DataView(bytes);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) {
    return null;
  }
  let orientation = 1;
  for (let at = 2; at + 9 < view.byteLength && view.getUint8(at) === 0xff;) {
    const marker = view.getUint8(at + 1);
    const isSize = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isSize) {
      return { width: view.getUint16(at + 7), height: view.getUint16(at + 5), orientation };
    }
    const length = view.getUint16(at + 2);
    if (marker === 0xe1) {
      orientation = readOrientation(view, at + 4, at + 2 + length) ?? orientation;
    }
    at += 2 + length;
  }
  return null;
}

function readOrientation(view: DataView, start: number, end: number): number | null {
  const EXIF = 0x45786966;
  const tiff = start + 6;
  if (end > view.byteLength || tiff + 8 > end || view.getUint32(start) !== EXIF) {
    return null;
  }
  const little = view.getUint16(tiff) === 0x4949;
  const directory = tiff + view.getUint32(tiff + 4, little);
  if (directory + 2 > end) {
    return null;
  }
  const count = view.getUint16(directory, little);
  for (let i = 0; i < count; i++) {
    const entry = directory + 2 + i * 12;
    if (entry + 12 > end) {
      return null;
    }
    if (view.getUint16(entry, little) === 0x0112) {
      const value = view.getUint16(entry + 8, little);
      return value >= 1 && value <= 8 ? value : null;
    }
  }
  return null;
}
