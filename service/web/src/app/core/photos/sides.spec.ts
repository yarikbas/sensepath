import { ImageItem } from '../catalog/catalog.models';
import { namedAfter, photosBySide } from './sides';

const image = (fileName: string | null, more: Partial<ImageItem> = {}) =>
  ({ id: fileName, fileName, status: 'Processed', duplicateOf: null, ...more }) as ImageItem;

describe('photosBySide', () => {
  it('finds the side in the name of the file', () => {
    const found = photosBySide([image('top.jpg'), image('front.png')]);
    expect([...found.keys()].sort()).toEqual(['front', 'top']);
    expect(found.get('top')?.id).toBe('top.jpg');
  });

  it('gives the free places to other photos and leaves out what does not count', () => {
    const found = photosBySide([
      image('front.jpg', { status: 'Rejected' }),
      image('back.jpg', { duplicateOf: 'x' }),
      image('IMG_1.jpg'),
      image(null),
      image('left.jpg'),
      image('left.jpg'),
    ]);
    expect([...found].map(([side, { id }]) => [side, id])).toEqual([
      ['left', 'left.jpg'],
      ['front', 'IMG_1.jpg'],
      ['back', null],
      ['right', 'left.jpg'],
    ]);
  });
});

describe('namedAfter', () => {
  it('keeps the photo and the end of its name', () => {
    const file = namedAfter('back', new File(['abc'], 'IMG_1.JPG', { type: 'image/jpeg' }));
    expect([file.name, file.type, file.size]).toEqual(['back.JPG', 'image/jpeg', 3]);
  });
});
