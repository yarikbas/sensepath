/** The header of a JPEG of this stored size, with the way the camera was held (EXIF 1–8). */
export function jpegHeld(orientation: number, width: number, height: number, little = false): File {
  const both = (value: number) => (little ? [value, 0] : [0, value]);
  const order = little ? [0x49, 0x49, 0x2a, 0] : [0x4d, 0x4d, 0, 0x2a];
  const offset = little ? [8, 0, 0, 0] : [0, 0, 0, 8];
  const count = little ? [1, 0, 0, 0] : [0, 0, 0, 1];
  const tag = little ? [0x12, 0x01] : [0x01, 0x12];
  const entry = [...tag, ...both(3), ...count, ...both(orientation), 0, 0];
  const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, ...order, ...offset, ...both(1), ...entry];
  const bytes = [
    ...[0xff, 0xd8, 0xff, 0xe1, 0, exif.length + 2, ...exif],
    ...[0xff, 0xc0, 0, 11, 8, 0, height, 0, width, 1, 1, 0x11, 0],
  ];
  return new File([new Uint8Array(bytes)], 'held.jpg', { type: 'image/jpeg' });
}
