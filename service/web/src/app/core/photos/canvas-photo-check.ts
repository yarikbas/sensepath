import { CHECKED_SIDE, PhotoCheck, PhotoFlaw, flawOf } from './photo-check';

/** Adapter: the browser itself measures the photo, so nothing is sent anywhere for that. */
export class CanvasPhotoCheck implements PhotoCheck {
  async check(photo: Blob): Promise<PhotoFlaw | 'Unreadable' | null> {
    const picture = await createImageBitmap(photo).catch(() => null);
    if (!picture) {
      return 'Unreadable';
    }
    try {
      const scale = Math.min(1, CHECKED_SIDE / Math.max(picture.width, picture.height));
      const width = Math.max(1, Math.round(picture.width * scale));
      const height = Math.max(1, Math.round(picture.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      context.imageSmoothingQuality = 'high';
      context.drawImage(picture, 0, 0, width, height);
      picture.close();
      const { data } = context.getImageData(0, 0, width, height);
      const grey = new Uint8Array(width * height);
      for (let i = 0; i < grey.length; i++) {
        grey[i] = 0.299 * data[4 * i] + 0.587 * data[4 * i + 1] + 0.114 * data[4 * i + 2];
      }
      return flawOf(grey, width, height);
    } catch {
      // Without a canvas nothing can be measured; the server looks at the photo anyway.
      return null;
    }
  }
}
