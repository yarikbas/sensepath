import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { strToU8, zipSync } from 'fflate';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { DatasetImport } from '../../core/catalog/dataset-import';
import { translocoTesting } from '../../../testing/i18n';
import { DatasetImportPanel } from './dataset-import-panel';

function archive(kind: 'training' | 'personal'): File {
  const coco = {
    images: [{ id: 1, file_name: 'a.jpg', width: 10, height: 10 }],
    categories: [{ id: 1, name: 'keys' }],
    annotations: [],
  };
  const passport = {
    format: 'sensepath-dataset',
    kind,
    name: 'Мої ключі',
    classes: [{ key: 'keys', name: 'Ключі' }],
  };
  const zip = zipSync({
    'a.json': strToU8(JSON.stringify(coco)),
    'sensepath.json': strToU8(JSON.stringify(passport)),
    'a.jpg': strToU8('photo'),
  });
  return new File([zip as Uint8Array<ArrayBuffer>], 'a.zip');
}

describe('DatasetImportPanel', () => {
  const api = { photoConsent: vi.fn(), givePhotoConsent: vi.fn() };
  const importer = { run: vi.fn() };
  const dataset = { id: 'd1', name: 'Мої ключі' };

  async function setup(itemsOnly = false, consent: string | null = '2026-12-01T10:00:00Z') {
    api.photoConsent.mockReset().mockResolvedValue(consent);
    api.givePhotoConsent.mockReset().mockResolvedValue('2026-12-22T12:00:00Z');
    importer.run.mockReset().mockResolvedValue({ dataset, added: 1, failed: [] });
    TestBed.configureTestingModule({
      imports: [DatasetImportPanel, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: CatalogApi, useValue: api },
        { provide: DatasetImport, useValue: importer },
      ],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(DatasetImportPanel);
    fixture.componentRef.setInput('itemsOnly', itemsOnly);
    const el: HTMLElement = fixture.nativeElement;
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    const take = async (file: File) => {
      const input = el.querySelector<HTMLInputElement>('input[type=file]')!;
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      input.dispatchEvent(new Event('change'));
      await vi.waitFor(async () => {
        await settle();
        expect(el.querySelector<HTMLButtonElement>('button.import')!.ariaDisabled).not.toBe('true');
      });
    };
    return { el, settle, take, navigate };
  }

  it('adds a dataset and opens it', async () => {
    const { take, navigate } = await setup();
    await take(archive('training'));
    expect(importer.run.mock.calls[0].slice(0, 2)).toEqual([
      expect.objectContaining({ name: 'Мої ключі' }),
      'training',
    ]);
    expect(navigate).toHaveBeenCalledWith(['/datasets', 'd1']);
  });

  it('asks for consent before the first photo', async () => {
    const { el, settle } = await setup(false, null);
    expect(el.querySelector('input[type=file]')).toBeNull();
    el.querySelector<HTMLButtonElement>('button.import')!.click();
    await settle();
    el.querySelector<HTMLButtonElement>('button.give-consent')!.click();
    await settle();
    expect(api.givePhotoConsent).toHaveBeenCalledTimes(1);
    expect(el.querySelector('.consent')).toBeNull();
    expect(el.querySelector('input[type=file]')).not.toBeNull();
  });

  it('takes only an own item where only items are kept', async () => {
    const { el, take } = await setup(true);
    await take(archive('training'));
    expect(el.querySelector('[role=alert]')?.textContent).toContain('не архів власного предмета');
    expect(importer.run).not.toHaveBeenCalled();
    await take(archive('personal'));
    expect(importer.run.mock.calls[0][1]).toBe('personal');
  });

  it('tells which photos are missing and leaves the way to the rest', async () => {
    const { el, take, navigate } = await setup();
    importer.run.mockResolvedValue({
      dataset,
      added: 4,
      failed: [{ name: 'b.jpg', reason: 'catalogErrors.FileTooLarge' }],
    });
    await take(archive('training'));
    expect(el.querySelector('.import-status')?.textContent).toContain(
      'Додано фото: 4. Не вдалося додати: 1.',
    );
    expect(el.querySelector('.failed')?.textContent).toContain('b.jpg: файл більший за 15 МБ');
    expect(el.querySelector('a')?.getAttribute('href')).toBe('/datasets/d1');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('says what is wrong with a file', async () => {
    const { el, take } = await setup();
    await take(new File(['x'], 'a.zip'));
    expect(el.querySelector('[role=alert]')?.textContent).toContain('не архів ZIP');
  });
});
