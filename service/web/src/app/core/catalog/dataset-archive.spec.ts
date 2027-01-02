import { TestBed } from '@angular/core/testing';
import { strToU8, zipSync } from 'fflate';
import { CatalogApi } from './catalog-api';
import { Dataset, PhotoCredit } from './catalog.models';
import { ArchiveError, MAX_ARCHIVE_PHOTOS, openArchive } from './dataset-archive';
import { DatasetExport } from './dataset-export';

const zipOf = (files: Record<string, unknown>, name = 'kitchen.zip'): File => {
  const packed = Object.entries(files).map(([path, content]) => [
    path,
    content instanceof Uint8Array
      ? content
      : strToU8(typeof content === 'string' ? content : JSON.stringify(content)),
  ]);
  // Hardly packed: the best packing of the big ones takes seconds.
  const zip = zipSync(Object.fromEntries(packed), { level: 1 });
  return new File([zip as Uint8Array<ArrayBuffer>], name);
};

const image = (id: number, file_name: string) => ({ id, file_name, width: 200, height: 100 });
const drawn = (image_id: number, category_id: number, bbox: number[]) => ({
  image_id,
  category_id,
  bbox,
});

describe('openArchive', () => {
  const coco = (images: unknown[]) => ({ images, categories: [], annotations: [] });
  const problemOf = (file: File) =>
    openArchive(file).then(
      () => null,
      (e: ArchiveError) => e.problem,
    );

  it('brings back everything our own export wrote', async () => {
    const credit: PhotoCredit = {
      source: 'Flickr',
      author: 'Ann',
      page: 'https://example.com/1',
      license: 'CC BY 2.0',
      licenseUrl: 'https://example.com/by',
    };
    const box = { classId: 'c1', x: 0.1, y: 0.2, width: 0.5, height: 0.25 };
    const photo = { fileName: null, width: 200, height: 100, boxes: [] };
    const api = {
      annotations: async () => [
        { ...photo, id: 'i1', downloadUrl: 'one', boxes: [box], credit },
        { ...photo, id: 'i2', downloadUrl: 'two' },
      ],
      downloadPhoto: async (url: string) => new Blob([url], { type: 'image/png' }),
    };
    TestBed.configureTestingModule({ providers: [{ provide: CatalogApi, useValue: api }] });
    const dataset: Dataset = {
      id: 'd1',
      name: 'Кухня',
      description: 'Посуд',
      status: 'Ready',
      classes: [
        { id: 'c1', key: 'cup', name: 'Чашка' },
        { id: 'c2', key: 'plate', name: 'Тарілка' },
      ],
      createdAt: '',
      updatedAt: '',
    };
    const zip = await TestBed.inject(DatasetExport).zip(
      dataset,
      () => undefined,
      new AbortController().signal,
    );

    const archive = await openArchive(new File([zip!], 'sensepath-kukhnia.zip'));

    expect(archive).toMatchObject({
      kind: 'training',
      name: 'Кухня',
      description: 'Посуд',
      classes: [
        { key: 'cup', name: 'Чашка' },
        { key: 'plate', name: 'Тарілка' },
      ],
    });
    const [first, second] = archive.photos;
    expect(first.boxes).toEqual([{ classKey: 'cup', x: 0.1, y: 0.2, width: 0.5, height: 0.25 }]);
    expect(first.credit).toEqual(credit);
    expect([second.boxes, second.credit]).toEqual([[], null]);
    const file = first.file();
    expect([file.name, file.type, await file.text()]).toEqual(['0001.png', 'image/png', 'one']);
  });

  it('takes an archive of another tool with several parts that count from the same numbers', async () => {
    const categories = [
      { id: 0, name: 'things' },
      { id: 1, name: 'Cell phone' },
    ];
    const part = { images: [image(0, 'a.jpg')], categories };
    const archive = await openArchive(
      zipOf({
        'README.txt': 'hello',
        'broken.json': '{',
        'train/_annotations.coco.json': { ...part, annotations: [drawn(0, 1, [20, 10, 40, 20])] },
        'train/a.jpg': 'train photo',
        'valid/_annotations.coco.json': { ...part, annotations: [] },
        'valid/a.jpg': 'valid photo',
      }),
    );

    expect(archive).toMatchObject({ kind: 'training', name: 'kitchen', description: null });
    // "things" is only a heading: nothing is drawn with it.
    expect(archive.classes).toEqual([{ key: 'cell-phone', name: 'Cell phone' }]);
    expect(await Promise.all(archive.photos.map((p) => p.file().text()))).toEqual([
      'train photo',
      'valid photo',
    ]);
    expect(archive.photos.map((p) => p.boxes.length)).toEqual([1, 0]);
  });

  it('keeps classes apart when their names would give the same key', async () => {
    const long = 'a'.repeat(60);
    const names = ['A B', 'A_B', `${long}1`, `${long}2`, '!', '?'];
    const archive = await openArchive(
      zipOf({
        'a.jpg': 'a',
        'coco.json': {
          images: [image(1, 'a.jpg')],
          categories: names.map((name, id) => ({ id, name })),
          annotations: names.map((_, id) => drawn(1, id, [id, 0, 10, 10])),
        },
      }),
    );

    const cut = 'a'.repeat(48);
    const keys = ['a-b', 'a-b-2', `${cut}aa`, `${cut}-2`, 'class', 'class-2'];
    expect(archive.classes).toEqual(keys.map((key, i) => ({ key, name: names[i] })));
    expect(archive.photos[0].boxes.map((b) => b.classKey)).toEqual(keys);
  });

  it('cuts boxes to the photo and drops those that show nothing', async () => {
    const archive = await openArchive(
      zipOf({
        'annotations/instances_train.json': {
          images: [image(7, 'a.jpg')],
          categories: [{ id: 1, name: 'cup' }],
          annotations: [
            drawn(7, 1, [150, -10, 100, 60]),
            drawn(7, 1, [300, 10, 10, 10]),
            drawn(7, 1, [10, 10, 0, 10]),
            drawn(7, 9, [10, 10, 10, 10]),
            { image_id: 7, category_id: 1, bbox: 'x' },
            null,
          ],
        },
        'images/train/a.jpg': 'photo',
        'images/val/a.jpg': 'another photo',
      }),
    );

    expect(archive.photos).toHaveLength(1);
    expect(archive.photos[0].boxes).toEqual([
      { classKey: 'cup', x: 0.75, y: 0, width: 0.25, height: 0.5 },
    ]);
    expect(await archive.photos[0].file().text()).toBe('photo');
  });

  it('says what is wrong with an archive', async () => {
    expect(await problemOf(new File(['not a zip'], 'a.zip'))).toBe('NotArchive');
    expect(await problemOf(zipOf({ 'a.jpg': 'photo' }))).toBe('NoAnnotations');
    expect(await problemOf(zipOf({ 'a.json': coco([image(1, 'gone.jpg')]) }))).toBe('NoPhotos');
  });

  it('refuses more photos than a dataset can have', async () => {
    const many = Array.from({ length: MAX_ARCHIVE_PHOTOS + 1 }, (_, i) => `${i}.jpg`);
    const photos = Object.fromEntries(many.map((name) => [name, 'x']));
    const list = coco(many.map((name, i) => image(i, name)));
    expect(await problemOf(zipOf({ 'a.json': list, ...photos }))).toBe('TooMany');
  });

  it('refuses files that would fill the memory', async () => {
    const huge = new File([], 'a.zip');
    Object.defineProperty(huge, 'size', { value: 2 ** 31 });
    expect(await problemOf(huge)).toBe('TooLarge');
    expect(await problemOf(zipOf({ 'a.json': new Uint8Array(51 * 1024 * 1024) }))).toBe('TooLarge');
  });

  it('refuses a photo that would fill the memory', async () => {
    const zeros = new Uint8Array(51 * 1024 * 1024);
    const archive = await openArchive(
      zipOf({
        'a.json': { images: [image(1, 'a.jpg')], categories: [], annotations: [] },
        'a.jpg': zeros,
      }),
    );
    expect(() => archive.photos[0].file()).toThrow(ArchiveError);
  });
});
