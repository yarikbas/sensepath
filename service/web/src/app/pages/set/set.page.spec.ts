import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { Dataset, ImageItem } from '../../core/catalog/catalog.models';
import { DatasetExport } from '../../core/catalog/dataset-export';
import { News } from '../../core/news/news.service';
import { Confirm } from '../../core/ui/confirm';
import { SAVE_FILE } from '../../core/ui/save-file';
import { translocoTesting } from '../../../testing/i18n';
import { IMAGE_POLL_MS } from '../../core/photos/poll';
import { SetPage } from './set.page';

const CUP = { id: 'c1', key: 'cup', name: 'Чашка', library: true };
const UMBRELLA = { id: 'c2', key: 'parasolia', name: 'Парасоля', library: false };
const DRAFT: Dataset = {
  id: 'd1',
  name: 'Коридор',
  description: null,
  status: 'Draft',
  classes: [CUP, UMBRELLA],
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-02T10:00:00Z',
  reviewNote: null,
};
const photo = (id: string, extra: Partial<ImageItem> = {}): ImageItem => ({
  id,
  fileName: `${id}.jpg`,
  contentType: 'image/jpeg',
  sizeBytes: 1,
  status: 'Processed',
  downloadUrl: 'data:,',
  thumbnailUrl: 'data:,',
  width: 640,
  height: 480,
  facesBlurred: 0,
  duplicateOf: null,
  rejection: null,
  createdAt: '2026-12-02T10:00:00Z',
  classId: 'c2',
  check: 'Waiting',
  refusal: null,
  ...extra,
});

describe('SetPage', () => {
  const api = {
    getDataset: vi.fn(),
    listImages: vi.fn(),
    photoConsent: vi.fn(),
    starter: vi.fn(),
    uploadImage: vi.fn(),
    deleteImage: vi.fn(),
    deleteDataset: vi.fn(),
    send: vi.fn(),
    reopen: vi.fn(),
  };
  const confirm = { ask: vi.fn() };
  const news = { refresh: vi.fn() };
  const exporter = { zip: vi.fn() };
  const saveFile = vi.fn();

  async function setup(
    dataset: Partial<Dataset> = {},
    images: ImageItem[] = [photo('i1')],
    consentAt: string | null = '2026-12-01T10:00:00Z',
  ) {
    [...Object.values(api), exporter.zip, saveFile, news.refresh].forEach((f) => f.mockReset());
    confirm.ask.mockReset().mockResolvedValue(true);
    api.getDataset.mockResolvedValue({ ...DRAFT, ...dataset });
    api.listImages.mockResolvedValue(images);
    api.photoConsent.mockResolvedValue(consentAt);
    api.starter.mockResolvedValue({ classes: [{ ...CUP, photos: 50, previewUrl: 'data:,' }] });
    TestBed.configureTestingModule({
      imports: [SetPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: CatalogApi, useValue: api },
        { provide: IMAGE_POLL_MS, useValue: 5 },
        { provide: Confirm, useValue: confirm },
        { provide: News, useValue: news },
        { provide: DatasetExport, useValue: exporter },
        { provide: SAVE_FILE, useValue: saveFile },
      ],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(SetPage);
    fixture.componentRef.setInput('id', 'd1');
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    const settle = async () => {
      for (let i = 0; i < 4; i++) {
        await fixture.whenStable();
        await new Promise((r) => setTimeout(r));
      }
      fixture.detectChanges();
    };
    await settle();
    const press = async (selector: string) => {
      el.querySelector<HTMLElement>(selector)!.click();
      await settle();
    };
    const choose = async (files: File[]) => {
      const input = el.querySelector<HTMLInputElement>('input[type=file]')!;
      Object.defineProperty(input, 'files', { value: files, configurable: true });
      input.dispatchEvent(new Event('change'));
      await settle();
    };
    return { el, press, choose, navigate, fixture };
  }

  const next = (el: HTMLElement) => el.querySelector('.next')!.textContent!;
  const jpeg = (name: string) => new File(['x'], name, { type: 'image/jpeg' });

  it('keeps photos by thing; those of the catalogue need nothing', async () => {
    const { el } = await setup({}, [
      photo('i1'),
      photo('i2', { classId: 'c1', fromCatalogue: true }),
    ]);
    const things = el.querySelectorAll('.thing');
    expect(things.length).toBe(1);
    expect(things[0].textContent).toContain('Парасоля');
    expect(things[0].querySelectorAll('.photos li').length).toBe(1);
    expect(el.querySelector('.ready')!.textContent).toContain('50 фото');
  });

  it('cannot be sent while an own thing has no photo', async () => {
    const { el, press } = await setup({}, []);
    expect(next(el)).toContain('Ще немає фото: Парасоля.');
    await press('button.send');
    expect(api.send).not.toHaveBeenCalled();
  });

  it('lets the server decide about photos that came with boxes and without a thing', async () => {
    api.listImages.mockResolvedValue([photo('p1', { classId: null })]);
    const { el } = await setup();
    expect(next(el)).not.toContain('Ще немає фото');
  });

  it('goes to the check, and into the catalogue only when the owner ticks it', async () => {
    const { el, press } = await setup();
    api.send.mockResolvedValue({ ...DRAFT, status: 'Labeling' });
    expect(el.querySelector<HTMLInputElement>('.publish input')!.checked).toBe(false);
    await press('button.send');
    expect(api.send).toHaveBeenLastCalledWith('d1', false);
    expect(next(el)).toContain('Перевірено 0 з 1 фото');
    expect(document.activeElement).toBe(el.querySelector('.next h2'));
    expect(news.refresh).toHaveBeenCalled();

    api.reopen.mockResolvedValue(DRAFT);
    await press('button.reopen');
    await press('.publish input');
    await press('button.send');
    expect(api.send).toHaveBeenLastCalledWith('d1', true);
  });

  it('is ready at once with things of the catalogue only', async () => {
    const { el } = await setup({ classes: [CUP] }, []);
    expect(el.querySelector('.send')!.textContent).toContain('Завершити датасет');
    expect(el.querySelector('.publish')).toBeNull();
  });

  it('says what came back from the check and what is wrong with each photo', async () => {
    const { el } = await setup({ reviewNote: 'Парасоля' }, [
      photo('i1', { check: 'Refused', refusal: 'Unclear' }),
      photo('i2', { check: 'Refused', refusal: 'Other', refusalNote: 'Це тростина' }),
    ]);
    expect(next(el)).toContain('не лишилося придатних фото для: Парасоля');
    const notes = [...el.querySelectorAll('.note.bad')].map((n) => n.textContent!.trim());
    expect(notes).toEqual(['Розмито або темно', 'Це тростина']);
  });

  it('explains a refusal of the server by the names of the things', async () => {
    const { el, press } = await setup();
    api.send.mockRejectedValue(
      new HttpErrorResponse({
        status: 409,
        error: { code: 'ClassWithoutPhotos', classes: ['Парасоля'] },
      }),
    );
    await press('button.send');
    expect(el.querySelector('.next [role=alert]')!.textContent).toContain('Парасоля');
  });

  it('leads a ready dataset to the training', async () => {
    const { el } = await setup({ status: 'Ready', publishesPhotos: true }, [
      photo('i1', { check: 'Accepted' }),
    ]);
    expect(el.querySelector('a.train')!.getAttribute('href')).toBe('/training?dataset=d1');
    expect(el.querySelector('input[type=file]')).toBeNull();
    expect(el.querySelector('.note.ok')!.textContent).toContain('У каталозі');
  });

  it('uploads photos of the thing, and says which files are of no use', async () => {
    const { el, choose } = await setup({}, []);
    api.uploadImage.mockResolvedValue(photo('i9'));
    await choose([jpeg('a.jpg'), new File(['x'], 'doc.pdf', { type: 'application/pdf' })]);
    expect(api.uploadImage).toHaveBeenCalledTimes(1);
    expect(api.uploadImage).toHaveBeenCalledWith('d1', expect.any(File), 'c2');
    expect(el.querySelector('.problems')!.textContent).toContain('doc.pdf');
    expect(el.querySelector('.photos-status')!.textContent).toContain('додано фото: 1');
  });

  it('asks for the consent before the first photo', async () => {
    const { el } = await setup({}, [], null);
    expect(el.querySelector('app-photo-consent')).not.toBeNull();
    expect(el.querySelector('input[type=file]')).toBeNull();
  });

  it('asks again until every photo is cleaned', async () => {
    const { el, fixture } = await setup({}, [
      photo('i1', { status: 'Uploaded', thumbnailUrl: null }),
    ]);
    api.listImages.mockResolvedValue([photo('i1')]);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelector('.photos img')).not.toBeNull();
    });
  });

  it('deletes a photo and the dataset only after a question', async () => {
    const { el, press, navigate } = await setup();
    confirm.ask.mockResolvedValue(false);
    await press('button.delete-photo');
    await press('button.delete');
    expect(api.deleteImage).not.toHaveBeenCalled();
    expect(api.deleteDataset).not.toHaveBeenCalled();

    confirm.ask.mockResolvedValue(true);
    await press('button.delete-photo');
    expect(api.deleteImage).toHaveBeenCalledWith('d1', 'i1');
    expect(el.querySelector('.photos')).toBeNull();
    await press('button.delete');
    expect(navigate).toHaveBeenCalledWith(['/datasets']);
  });

  it('gives a copy of a ready dataset', async () => {
    const { press } = await setup({ status: 'Ready' });
    const zip = new Blob(['x']);
    exporter.zip.mockResolvedValue(zip);
    await press('button.export');
    expect(saveFile).toHaveBeenCalledWith(zip, expect.stringMatching(/^sensepath-.*\.zip$/));
  });
});
