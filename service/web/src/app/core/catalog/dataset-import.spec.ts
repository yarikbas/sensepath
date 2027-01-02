import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { CatalogApi } from './catalog-api';
import { Archive, ArchiveError, ArchivedPhoto } from './dataset-archive';
import { jpegHeld } from '../../../testing/jpeg';
import { BUSY_WAIT_MS, DatasetImport } from './dataset-import';

const photo = (name: string, extra: Partial<ArchivedPhoto> = {}): ArchivedPhoto => ({
  name,
  boxes: [],
  drawnOn: { width: 40, height: 20 },
  credit: null,
  file: () => new File([name], name, { type: 'image/jpeg' }),
  ...extra,
});
const box = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };
const credit = { source: 's', author: null, page: 'p', license: 'l', licenseUrl: 'u' };

const kitchen: Archive = {
  kind: 'training',
  name: 'Кухня',
  description: null,
  classes: [
    { key: 'cup', name: 'Чашка' },
    { key: 'my-pan', name: 'Пательня' },
  ],
  photos: [
    photo('1.jpg', { boxes: [{ ...box, classKey: 'my-pan' }] }),
    photo('2.jpg'),
    photo('3.jpg', { credit }),
  ],
};

describe('DatasetImport', () => {
  const api = {
    listClasses: vi.fn(),
    createClass: vi.fn(),
    createDataset: vi.fn(),
    uploadImage: vi.fn(),
    saveLabels: vi.fn(),
    deleteImage: vi.fn(),
    deleteClass: vi.fn(),
  };
  const progress = vi.fn();
  let importer: DatasetImport;

  beforeEach(() => {
    Object.values(api).forEach((f) => f.mockReset());
    progress.mockReset();
    api.listClasses.mockResolvedValue([{ id: 'c1', key: 'cup', name: 'Горня', library: true }]);
    api.createClass.mockResolvedValue({ id: 'c2', key: 'my-pan', name: 'Пательня' });
    api.createDataset.mockResolvedValue({ id: 'd1', name: 'Кухня' });
    api.uploadImage.mockImplementation(async (_: string, file: File) => ({ id: `i-${file.name}` }));
    TestBed.configureTestingModule({
      providers: [
        { provide: CatalogApi, useValue: api },
        { provide: BUSY_WAIT_MS, useValue: 0 },
      ],
    });
    importer = TestBed.inject(DatasetImport);
  });

  const run = (archive = kitchen, kind: 'training' | 'personal' = 'training') =>
    importer.run(archive, kind, progress, new AbortController().signal);

  it('makes a draft with the photos, the boxes and the credits', async () => {
    const result = await run();

    expect(api.createClass.mock.calls).toEqual([[{ key: 'my-pan', name: 'Пательня' }]]);
    expect(api.createDataset).toHaveBeenCalledWith({
      name: 'Кухня',
      description: null,
      classIds: ['c1', 'c2'],
      kind: 'training',
    });
    expect(api.uploadImage.mock.calls[0][2]).toBe('c2');
    expect(api.saveLabels.mock.calls).toEqual([
      ['d1', 'i-1.jpg', [{ ...box, classId: 'c2' }], null],
      ['d1', 'i-3.jpg', [], credit],
    ]);
    expect(result).toEqual({ dataset: { id: 'd1', name: 'Кухня' }, added: 3, failed: [] });
    expect(progress.mock.calls.at(-1)).toEqual([3, 3]);
  });

  it('turns the boxes together with the photo', async () => {
    const stored = photo('1.jpg', {
      boxes: [{ ...box, classKey: 'cup' }],
      file: () => jpegHeld(6, 40, 20),
    });
    await run({ ...kitchen, photos: [stored] });

    const [turned] = api.saveLabels.mock.calls[0][2];
    expect(turned.x).toBeCloseTo(0.4);
    expect(turned).toMatchObject({ y: 0.1, width: 0.4, height: 0.3, classId: 'c1' });
  });

  it('sends only photos for a personal item', async () => {
    await run(kitchen, 'personal');
    expect(api.createDataset.mock.calls[0][0].kind).toBe('personal');
    expect(api.saveLabels).not.toHaveBeenCalled();
  });

  it('goes on after a bad photo and keeps none without its boxes', async () => {
    const tooLarge = () => {
      throw new ArchiveError('TooLarge');
    };
    api.saveLabels.mockRejectedValueOnce(
      new HttpErrorResponse({ status: 400, error: { code: 'InvalidBox' } }),
    );

    const { added, failed } = await run({
      ...kitchen,
      photos: [...kitchen.photos, photo('4.jpg', { file: tooLarge })],
    });

    expect(added).toBe(2);
    expect(failed).toEqual([
      { name: '1.jpg', reason: 'catalogErrors.InvalidBox' },
      { name: '4.jpg', reason: 'catalogErrors.FileTooLarge' },
    ]);
    expect(api.deleteImage.mock.calls).toEqual([['d1', 'i-1.jpg']]);
  });

  it('waits when it sends too fast', async () => {
    api.uploadImage.mockRejectedValueOnce(new HttpErrorResponse({ status: 429 }));
    expect((await run()).added).toBe(3);
    expect(api.uploadImage).toHaveBeenCalledTimes(4);
  });

  it('waits also with the classes and the dataset itself', async () => {
    const busy = new HttpErrorResponse({ status: 429 });
    api.listClasses.mockRejectedValueOnce(busy);
    api.createClass.mockRejectedValueOnce(busy);
    api.createDataset.mockRejectedValueOnce(busy);
    expect((await run()).added).toBe(3);
  });

  it('leaves no classes behind when there is no dataset', async () => {
    const down = new HttpErrorResponse({ status: 503 });
    api.createDataset.mockRejectedValue(down);
    api.deleteClass.mockRejectedValue(down);
    await expect(run()).rejects.toBe(down);
    expect(api.deleteClass.mock.calls).toEqual([['c2']]);
  });

  it('leaves no classes behind when one of them could not be made', async () => {
    const down = new HttpErrorResponse({ status: 503 });
    api.deleteClass.mockResolvedValue(undefined);
    api.createClass.mockResolvedValueOnce({ id: 'c5' }).mockRejectedValueOnce(down);
    const classes = [...kitchen.classes, { key: 'lid', name: 'Кришка' }];
    await expect(run({ ...kitchen, classes })).rejects.toBe(down);
    expect(api.createDataset).not.toHaveBeenCalled();
    expect(api.deleteClass.mock.calls).toEqual([['c5']]);
  });

  it('stops when the page is left', async () => {
    const stop = new AbortController();
    progress.mockImplementation(() => stop.abort());
    await importer.run(kitchen, 'training', progress, stop.signal);
    expect(api.uploadImage).toHaveBeenCalledTimes(1);
  });
});
