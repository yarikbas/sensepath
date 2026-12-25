import { TestBed } from '@angular/core/testing';
import { strFromU8, unzipSync } from 'fflate';
import { CatalogApi } from './catalog-api';
import { AnnotatedImage, Dataset } from './catalog.models';
import { DatasetExport } from './dataset-export';

const kitchen: Dataset = {
  id: 'd1',
  name: 'Кухня',
  description: null,
  status: 'Ready',
  classes: [
    { id: 'c1', key: 'cup', name: 'Чашка' },
    { id: 'c2', key: 'plate', name: 'Тарілка' },
  ],
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-02T10:00:00Z',
};

const annotated = (id: string, extra: Partial<AnnotatedImage> = {}): AnnotatedImage => ({
  id,
  fileName: `${id}.jpg`,
  downloadUrl: `http://storage/${id}?sig=1`,
  width: 200,
  height: 100,
  boxes: [],
  ...extra,
});

describe('DatasetExport', () => {
  const api = { annotations: vi.fn(), listImages: vi.fn(), downloadPhoto: vi.fn() };
  let exporter: DatasetExport;

  beforeEach(() => {
    Object.values(api).forEach((f) => f.mockReset());
    api.downloadPhoto.mockImplementation(
      async (url: string) => new Blob([url], { type: 'image/jpeg' }),
    );
    TestBed.configureTestingModule({ providers: [{ provide: CatalogApi, useValue: api }] });
    exporter = TestBed.inject(DatasetExport);
  });

  async function files(dataset = kitchen, progress = vi.fn(), stop = new AbortController()) {
    const zip = await exporter.zip(dataset, progress, stop.signal);
    return unzipSync(new Uint8Array(await zip!.arrayBuffer()));
  }

  const json = (bytes: Uint8Array) => JSON.parse(strFromU8(bytes));

  it('puts the photos and their boxes into a COCO archive', async () => {
    api.annotations.mockResolvedValue([
      annotated('i1', { boxes: [{ classId: 'c2', x: 0.1, y: 0.2, width: 0.5, height: 0.25 }] }),
      annotated('i2'),
    ]);

    const zip = await files();

    expect(Object.keys(zip).sort()).toEqual([
      'annotations/instances_default.json',
      'images/default/0001.jpg',
      'images/default/0002.jpg',
      'sensepath.json',
    ]);
    expect(strFromU8(zip['images/default/0002.jpg'])).toBe('http://storage/i2?sig=1');
    const coco = json(zip['annotations/instances_default.json']);
    expect(coco.categories).toEqual([
      { id: 1, name: 'cup' },
      { id: 2, name: 'plate' },
    ]);
    expect(coco.images).toEqual([
      { id: 1, file_name: '0001.jpg', width: 200, height: 100 },
      { id: 2, file_name: '0002.jpg', width: 200, height: 100 },
    ]);
    expect(coco.annotations).toEqual([
      { id: 1, image_id: 1, category_id: 2, bbox: [20, 20, 100, 25], area: 2500, iscrowd: 0 },
    ]);
  });

  it('says what the archive is, so that it can come back as the same kind', async () => {
    api.annotations.mockResolvedValue([annotated('i1')]);

    expect(json((await files())['sensepath.json'])).toEqual({
      format: 'sensepath-dataset',
      version: 1,
      kind: 'training',
      name: 'Кухня',
      description: null,
      classes: [
        { key: 'cup', name: 'Чашка' },
        { key: 'plate', name: 'Тарілка' },
      ],
      credits: {},
    });
  });

  it('takes the cleaned photos of a personal item, which has no boxes', async () => {
    api.listImages.mockResolvedValue([
      { ...annotated('i1'), status: 'Processed' },
      { ...annotated('i2'), status: 'Uploaded' },
      { ...annotated('i3'), status: 'Rejected', downloadUrl: null },
    ]);

    const zip = await files({ ...kitchen, kind: 'personal', classes: [kitchen.classes[0]] });

    expect(json(zip['sensepath.json']).kind).toBe('personal');
    expect(Object.keys(zip).filter((n) => n.startsWith('images/'))).toEqual([
      'images/default/0001.jpg',
    ]);
    expect(api.annotations).not.toHaveBeenCalled();
  });

  it('names the authors of ready-made photos, as their licence asks', async () => {
    const credit = {
      source: 'Open Images V7',
      author: 'Ann Photographer',
      page: 'https://flickr.com/p/1',
      license: 'CC BY 2.0',
      licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
    };
    api.annotations.mockResolvedValue([annotated('i1', { credit }), annotated('i2')]);

    const credits = strFromU8((await files())['CREDITS.txt']);

    expect(credits).toContain(
      '0001.jpg: Ann Photographer, https://flickr.com/p/1, Open Images V7, CC BY 2.0 (https://creativecommons.org/licenses/by/2.0/)',
    );
    expect(credits).not.toContain('0002.jpg');
  });

  it('names files by what they are', async () => {
    api.annotations.mockResolvedValue([annotated('i1')]);
    api.downloadPhoto.mockResolvedValue(new Blob(['x'], { type: 'image/png' }));

    expect(Object.keys(await files())).toContain('images/default/0001.png');
  });

  it('gets fresh links when the old ones have expired on a slow connection', async () => {
    api.annotations
      .mockResolvedValueOnce([annotated('i1'), annotated('i2')])
      .mockResolvedValueOnce([
        annotated('i1', { downloadUrl: 'http://storage/i1?sig=2' }),
        annotated('i2', { downloadUrl: 'http://storage/i2?sig=2' }),
      ]);
    api.downloadPhoto.mockImplementation(async (url: string) => {
      if (url === 'http://storage/i2?sig=1') {
        throw new Error('403');
      }
      return new Blob([url], { type: 'image/jpeg' });
    });

    const zip = await files();

    expect(strFromU8(zip['images/default/0002.jpg'])).toBe('http://storage/i2?sig=2');
  });

  it('keeps to the photos it began with when others are cleaned meanwhile', async () => {
    const box = { classId: 'c1', x: 0, y: 0, width: 1, height: 1 };
    api.annotations
      .mockResolvedValueOnce([annotated('a'), annotated('c', { boxes: [box] })])
      .mockResolvedValueOnce([
        annotated('a', { downloadUrl: 'http://storage/a?sig=2' }),
        annotated('b', { downloadUrl: 'http://storage/b?sig=2' }),
        annotated('c', { downloadUrl: 'http://storage/c?sig=2' }),
      ]);
    api.downloadPhoto.mockImplementation(async (url: string) => {
      if (url === 'http://storage/c?sig=1') {
        throw new Error('403');
      }
      return new Blob([url], { type: 'image/jpeg' });
    });

    const zip = await files();

    expect(strFromU8(zip['images/default/0002.jpg'])).toBe('http://storage/c?sig=2');
    const coco = json(zip['annotations/instances_default.json']);
    expect(coco.images.map((i: { file_name: string }) => i.file_name)).toEqual([
      '0001.jpg',
      '0002.jpg',
    ]);
    expect(coco.annotations[0].image_id).toBe(2);
  });

  it('fails when a photo has been deleted meanwhile', async () => {
    api.annotations.mockResolvedValueOnce([annotated('i1')]).mockResolvedValueOnce([]);
    api.downloadPhoto.mockRejectedValue(new Error('404'));

    await expect(files()).rejects.toThrow('i1 is gone');
    expect(api.downloadPhoto).toHaveBeenCalledTimes(1);
  });

  it('fails rather than leave a photo out in silence', async () => {
    api.annotations.mockResolvedValue([annotated('i1')]);
    api.downloadPhoto.mockRejectedValue(new Error('gone'));

    await expect(files()).rejects.toThrow('gone');
  });

  it('tells how far it is and stops when nobody waits for it', async () => {
    api.annotations.mockResolvedValue([annotated('i1'), annotated('i2'), annotated('i3')]);
    const stop = new AbortController();
    const progress = vi.fn((done: number) => done === 1 && stop.abort());

    expect(await exporter.zip(kitchen, progress, stop.signal)).toBeNull();

    expect(progress).toHaveBeenCalledWith(1, 3);
    expect(api.downloadPhoto).toHaveBeenCalledTimes(1);
  });
});
