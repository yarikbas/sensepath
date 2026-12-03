import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
import { DatasetPage } from './dataset.page';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { Dataset, ImageItem } from '../../core/catalog/catalog.models';
import { translocoTesting } from '../../../testing/i18n';

const draft: Dataset = {
  id: 'd1',
  name: 'Кухня',
  description: 'Посуд удома',
  status: 'Draft',
  classes: [
    { id: 'c1', key: 'cup', name: 'Чашка' },
    { id: 'c2', key: 'plate', name: 'Тарілка' },
  ],
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-02T10:00:00Z',
};

const photo = (id: string, fileName: string): ImageItem => ({
  id,
  fileName,
  contentType: 'image/jpeg',
  sizeBytes: 1000,
  status: 'Uploaded',
  downloadUrl: `http://localhost:8080/catalog-images/datasets/d1/${id}?sig=1`,
  createdAt: '2026-12-02T10:00:00Z',
});

describe('DatasetPage', () => {
  const api = {
    getDataset: vi.fn(),
    listImages: vi.fn(),
    uploadImage: vi.fn(),
    deleteImage: vi.fn(),
    deleteDataset: vi.fn(),
  };

  async function setup(
    dataset: Dataset | HttpErrorResponse = draft,
    images: ImageItem[] = [photo('i1', 'чашка.jpg')],
  ) {
    Object.values(api).forEach((f) => f.mockReset());
    if (dataset instanceof HttpErrorResponse) {
      api.getDataset.mockRejectedValue(dataset);
    } else {
      api.getDataset.mockResolvedValue(dataset);
    }
    api.listImages.mockResolvedValue(images);
    await TestBed.configureTestingModule({
      imports: [DatasetPage, translocoTesting()],
      providers: [provideRouter([]), { provide: CatalogApi, useValue: api }],
    }).compileComponents();
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(DatasetPage);
    fixture.componentRef.setInput('id', 'd1');
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, router };
  }

  async function settle(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) {
    for (let i = 0; i < 5; i++) {
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r, 0));
    }
    fixture.detectChanges();
  }

  function choose(el: HTMLElement, files: File[]) {
    const input = el.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: files, configurable: true });
    input.dispatchEvent(new Event('change'));
  }

  const jpeg = (name: string, size = 10) =>
    new File([new Uint8Array(size)], name, { type: 'image/jpeg' });

  it('shows the dataset, its classes and photos with text alternatives', async () => {
    const { el } = await setup();
    expect(el.querySelector('h1')?.textContent).toContain('Кухня');
    expect(el.textContent).toContain('Чернетка');
    expect(el.textContent).toContain('Посуд удома');
    expect([...el.querySelectorAll('.classes li')].map((li) => li.textContent?.trim())).toEqual([
      'Чашка',
      'Тарілка',
    ]);
    const img = el.querySelector('img')!;
    expect(img.getAttribute('alt')).toBe('Фото чашка.jpg');
    expect(img.getAttribute('src')).toContain('/catalog-images/datasets/d1/i1');
    expect(el.querySelector('a.edit')?.getAttribute('href')).toBe('/datasets/d1/edit');
  });

  it('uploads the chosen photos one by one and reports progress', async () => {
    const { fixture, el } = await setup();
    api.uploadImage.mockImplementation(async (_: string, f: File) => photo(f.name, f.name));
    api.listImages.mockResolvedValue([
      photo('i1', 'чашка.jpg'),
      photo('i2', 'a.jpg'),
      photo('i3', 'b.jpg'),
    ]);

    choose(el, [jpeg('a.jpg'), jpeg('b.jpg')]);
    await settle(fixture);

    expect(api.uploadImage).toHaveBeenCalledTimes(2);
    expect(api.uploadImage.mock.calls[0][0]).toBe('d1');
    expect(el.querySelectorAll('img').length).toBe(3);
    expect(el.querySelector('.upload-status')?.textContent).toContain('Завантажено фото: 2');
  });

  it('skips files the catalog would refuse and says why', async () => {
    const { fixture, el } = await setup();
    api.uploadImage.mockResolvedValue(photo('i2', 'ok.jpg'));

    choose(el, [
      new File(['x'], 'doc.pdf', { type: 'application/pdf' }),
      jpeg('huge.jpg', 15 * 1024 * 1024 + 1),
      jpeg('ok.jpg'),
    ]);
    await settle(fixture);

    expect(api.uploadImage).toHaveBeenCalledTimes(1);
    const alert = el.querySelector('[role="alert"]')!.textContent!;
    expect(alert).toContain('«doc.pdf»: непідтримуваний формат');
    expect(alert).toContain('«huge.jpg»: файл більший за 15 МБ');
    expect(el.querySelector('.upload-status')?.textContent).toContain('Завантажено фото: 1');
  });

  it('deletes a photo', async () => {
    const { fixture, el } = await setup();
    api.deleteImage.mockResolvedValue(undefined);
    el.querySelector<HTMLButtonElement>('button[aria-label="Видалити фото чашка.jpg"]')!.click();
    await settle(fixture);
    expect(api.deleteImage).toHaveBeenCalledWith('d1', 'i1');
    expect(el.querySelectorAll('img').length).toBe(0);
    expect(el.querySelector('.upload-status')?.textContent).toContain('Фото видалено');
  });

  it('asks once more before deleting the dataset, then returns to the list', async () => {
    const { fixture, el, router } = await setup();
    api.deleteDataset.mockResolvedValue(undefined);
    el.querySelector<HTMLButtonElement>('button.delete')!.click();
    fixture.detectChanges();
    expect(api.deleteDataset).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Цю дію не можна скасувати');

    el.querySelector<HTMLButtonElement>('button.confirm-delete')!.click();
    await settle(fixture);
    expect(api.deleteDataset).toHaveBeenCalledWith('d1');
    expect(router.navigate).toHaveBeenCalledWith(['/datasets']);
  });

  it('offers no changes while the dataset is being labeled', async () => {
    const { el } = await setup({ ...draft, status: 'Labeling' });
    expect(el.textContent).toContain('змінювати його зараз не можна');
    expect(el.querySelector('input[type="file"]')).toBeNull();
    expect(el.querySelector('a.edit')).toBeNull();
    expect(el.querySelector('button.delete-photo')).toBeNull();
  });

  it('says so when the dataset does not exist or is not yours', async () => {
    const { el } = await setup(new HttpErrorResponse({ status: 404, error: { code: 'NotFound' } }));
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Не знайдено');
  });
});
