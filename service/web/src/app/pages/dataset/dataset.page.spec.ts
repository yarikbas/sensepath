import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
import { DatasetPage } from './dataset.page';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { Role } from '../../core/auth/auth.models';
import { Dataset, ImageItem } from '../../core/catalog/catalog.models';
import { translocoTesting } from '../../../testing/i18n';
import { later } from '../../../testing/later';
import { IMAGE_POLL_MS } from './dataset.page';
import { SITE_HOST } from '../../core/catalog/labeling-tool';
import { PHOTO_CHECK } from '../../core/photos/photo-check';
import { News } from '../../core/news/news.service';
import { Confirm } from '../../core/ui/confirm';
import { DatasetExport } from '../../core/catalog/dataset-export';
import { SAVE_FILE } from '../../core/ui/save-file';
import { AuthService } from '../../core/auth/auth.service';
import { DeviceModel } from '../../core/devices/device-model';
import { PUBLISHED } from '../../../testing/devices';
import { fakeAuth } from '../../../testing/auth';
import { openPart } from '../../../testing/steps';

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

const photo = (id: string, fileName: string, extra: Partial<ImageItem> = {}): ImageItem => ({
  id,
  fileName,
  contentType: 'image/jpeg',
  sizeBytes: 1000,
  status: 'Processed',
  downloadUrl: `http://localhost:8080/catalog-images/datasets/d1/${id}.clean?sig=1`,
  thumbnailUrl: `http://localhost:8080/catalog-images/datasets/d1/${id}.thumb?sig=1`,
  width: 640,
  height: 480,
  facesBlurred: 0,
  duplicateOf: null,
  rejection: null,
  createdAt: '2026-12-02T10:00:00Z',
  ...extra,
});

const labeling = { url: 'http://localhost:8090/projects/3/data', done: 1, total: 2 };

const waiting = (id: string, fileName: string): ImageItem =>
  photo(id, fileName, {
    status: 'Uploaded',
    downloadUrl: `http://localhost:8080/catalog-images/datasets/d1/${id}?sig=1`,
    thumbnailUrl: null,
    width: null,
    height: null,
    facesBlurred: null,
  });

describe('DatasetPage', () => {
  const api = {
    getDataset: vi.fn(),
    listImages: vi.fn(),
    uploadImage: vi.fn(),
    deleteImage: vi.fn(),
    deleteDataset: vi.fn(),
    startLabeling: vi.fn(),
    getLabeling: vi.fn(),
    submitLabeling: vi.fn(),
    markPersonalReady: vi.fn(),
    reopenPersonal: vi.fn(),
    photoConsent: vi.fn(),
    givePhotoConsent: vi.fn(),
  };

  const confirm = { ask: vi.fn() };
  const news = { refresh: vi.fn() };
  const photoCheck = { check: vi.fn() };
  const device = { load: vi.fn() };
  const exporter = { zip: vi.fn() };
  const saveFile = vi.fn();

  async function setup(
    dataset: Dataset | HttpErrorResponse = draft,
    images: ImageItem[] = [photo('i1', 'чашка.jpg')],
    consentAt: string | null = '2026-12-01T10:00:00Z',
    { site = 'localhost', mode = 'helper' as Role } = {},
  ) {
    Object.values(api).forEach((f) => f.mockReset());
    confirm.ask.mockReset().mockResolvedValue(true);
    news.refresh.mockReset();
    exporter.zip.mockReset();
    saveFile.mockReset();
    photoCheck.check.mockReset().mockResolvedValue(null);
    if (dataset instanceof HttpErrorResponse) {
      api.getDataset.mockRejectedValue(dataset);
    } else {
      api.getDataset.mockResolvedValue(dataset);
    }
    api.listImages.mockResolvedValue(images);
    api.photoConsent.mockResolvedValue(consentAt);
    api.getLabeling.mockResolvedValue(labeling);
    await TestBed.configureTestingModule({
      imports: [DatasetPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: CatalogApi, useValue: api },
        { provide: IMAGE_POLL_MS, useValue: 5 },
        { provide: Confirm, useValue: confirm },
        { provide: PHOTO_CHECK, useValue: photoCheck },
        { provide: News, useValue: news },
        { provide: SITE_HOST, useValue: site },
        { provide: DatasetExport, useValue: exporter },
        { provide: SAVE_FILE, useValue: saveFile },
        { provide: AuthService, useValue: fakeAuth(mode) },
        { provide: DeviceModel, useValue: device },
      ],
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
    // The small preview is shown; the cleaned full-size copy opens from a link.
    expect(img.getAttribute('src')).toContain('/datasets/d1/i1.thumb');
    expect(el.querySelector('.photos a')?.getAttribute('href')).toContain('/datasets/d1/i1.clean');
    expect(el.querySelector('a.edit')?.getAttribute('href')).toBe('/datasets/d1/edit');
  });

  it('explains what happens to photos and asks for consent before the first one', async () => {
    const { fixture, el } = await setup(draft, [], null);
    document.body.append(el);
    api.givePhotoConsent.mockResolvedValue('2026-12-22T12:00:00Z');

    expect(el.querySelector('input[type="file"]')).toBeNull();
    const consent = el.querySelector('.consent')!.textContent!;
    expect(consent).toContain('розмиваємо знайдені обличчя');
    expect(consent).toContain('адміністратор');

    el.querySelector<HTMLButtonElement>('button.give-consent')!.click();
    await settle(fixture);

    expect(api.givePhotoConsent).toHaveBeenCalledTimes(1);
    expect(el.querySelector('.consent')).toBeNull();
    expect(el.querySelector('input[type="file"]')).not.toBeNull();
    expect(el.querySelector('.consent-given')?.textContent).toContain('22 груд. 2026');
    expect(el.querySelector('.upload-status')?.textContent).toContain('Згоду збережено');
    // Keyboard and screen reader users continue from the button that replaced the pressed one.
    expect(document.activeElement).toBe(el.querySelector('button.add-photos'));
    el.remove();
  });

  it('keeps asking when the consent could not be saved', async () => {
    const { fixture, el } = await setup(draft, [], null);
    api.givePhotoConsent.mockRejectedValue(new HttpErrorResponse({ status: 503 }));

    el.querySelector<HTMLButtonElement>('button.give-consent')!.click();
    await settle(fixture);

    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(el.querySelector<HTMLButtonElement>('button.give-consent')!.disabled).toBe(false);
  });

  it('asks to look for faces the blurring has missed while photos can be deleted', async () => {
    const { fixture, el } = await setup(draft, [waiting('i1', 'чашка.jpg')]);
    expect(el.querySelector('.check-faces')).toBeNull();

    api.listImages.mockResolvedValue([photo('i1', 'чашка.jpg')]);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelector('.check-faces')?.textContent).toContain('дрібні обличчя');
    });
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

  it('continues from the next photo after deleting one, and from the heading after the last', async () => {
    const { fixture, el } = await setup(draft, [photo('i1', 'a.jpg'), photo('i2', 'b.jpg')]);
    document.body.append(el);
    api.deleteImage.mockResolvedValue(undefined);

    el.querySelector<HTMLButtonElement>('button.delete-photo')!.click();
    await settle(fixture);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Видалити фото b.jpg');

    el.querySelector<HTMLButtonElement>('button.delete-photo')!.click();
    await settle(fixture);
    expect(document.activeElement).toBe(el.querySelector('.photos-title'));
    el.remove();
  });

  it('does not bring a deleted photo back with a list that was asked for before', async () => {
    const { fixture, el } = await setup(draft, [photo('i1', 'a.jpg'), waiting('i2', 'b.jpg')]);
    const old = later<ImageItem[]>();
    const asked = api.listImages.mock.calls.length;
    api.listImages.mockReturnValueOnce(old.promise).mockResolvedValue([photo('i2', 'b.jpg')]);
    await vi.waitFor(() => expect(api.listImages.mock.calls.length).toBeGreaterThan(asked));

    el.querySelector<HTMLButtonElement>('[data-photo="i1"] .delete-photo')!.click();
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelector('[data-photo="i1"]')).toBeNull();
    });
    old.resolve([photo('i1', 'a.jpg'), photo('i2', 'b.jpg')]);

    // The photo that was being cleaned is still followed to its end.
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelector('[data-photo="i2"] img')?.getAttribute('src')).toContain('i2.thumb');
    });
    expect(el.querySelector('[data-photo="i1"]')).toBeNull();
  });

  it('changes nothing when the person says no', async () => {
    const { fixture, el } = await setup();
    confirm.ask.mockResolvedValue(false);
    for (const button of ['delete-photo', 'start-labeling', 'delete']) {
      el.querySelector<HTMLButtonElement>(`button.${button}`)!.click();
      await settle(fixture);
    }
    expect(confirm.ask).toHaveBeenCalledTimes(3);
    expect(api.deleteImage).not.toHaveBeenCalled();
    expect(api.startLabeling).not.toHaveBeenCalled();
    expect(api.deleteDataset).not.toHaveBeenCalled();
  });

  it('asks once more before deleting the dataset, then returns to the list', async () => {
    const { fixture, el, router } = await setup();
    api.deleteDataset.mockResolvedValue(undefined);
    el.querySelector<HTMLButtonElement>('button.delete')!.click();
    await settle(fixture);
    expect(confirm.ask).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'dataset.confirmDelete', params: { name: 'Кухня' } }),
    );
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

  it('says what happened to each photo after cleaning', async () => {
    const { el } = await setup(draft, [
      photo('i1', 'чашка.jpg', { facesBlurred: 2 }),
      photo('i2', 'копія.jpg', { duplicateOf: 'i1' }),
      photo('i3', 'шум.jpg', {
        status: 'Rejected',
        rejection: 'Unreadable',
        downloadUrl: null,
        thumbnailUrl: null,
      }),
    ]);
    const items = [...el.querySelectorAll('.photos li')].map((li) => li.textContent ?? '');
    expect(items[0]).toContain('Розмито облич: 2');
    expect(items[1]).toContain('Схоже на «чашка.jpg»');
    expect(items[2]).toContain('Не вдалося прочитати зображення');
    expect(el.querySelectorAll('img').length).toBe(2);
  });

  it('shows photos still being cleaned and refreshes until they are ready', async () => {
    const ready = photo('i1', 'чашка.jpg');
    const { fixture, el } = await setup(draft, [waiting('i1', 'чашка.jpg')]);
    // While a photo waits for cleaning nothing of it is shown: faces may not be blurred yet.
    expect(el.querySelector('img')).toBeNull();
    expect(el.querySelector('.photos li')?.textContent).toContain('Обробляємо');

    api.listImages.mockResolvedValue([ready]);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelector('img')).not.toBeNull();
    });
    const calls = api.listImages.mock.calls.length;
    await new Promise((r) => setTimeout(r, 30));
    expect(api.listImages.mock.calls.length).toBe(calls);
  });

  it('says aloud how many photos are fit and which are not once all are cleaned', async () => {
    const { fixture, el } = await setup(draft, []);
    const rejected = photo('i2', 'шум.jpg', { status: 'Rejected', rejection: 'Unreadable' });
    const said = () => el.querySelector('.upload-status')!.textContent!.trim();
    const sent = [waiting('i1', 'a.jpg'), waiting('i2', 'шум.jpg')];
    api.uploadImage.mockResolvedValueOnce(sent[0]).mockResolvedValueOnce(sent[1]);
    // The second photo is refused before the first list comes, the first one is still being cleaned.
    api.listImages.mockResolvedValueOnce([sent[0], rejected]);
    api.listImages.mockResolvedValue([photo('i1', 'a.jpg'), rejected]);

    choose(el, [jpeg('a.jpg'), jpeg('шум.jpg')]);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(said()).toBe('Фото оброблено. Придатних: 1, відхилено: 1 (шум.jpg).');
    });
  });

  it('does not count photos that were cleaned earlier', async () => {
    const { fixture, el } = await setup(draft, [photo('i0', 'давня.jpg'), waiting('i1', 'a.jpg')]);
    api.listImages.mockResolvedValue([photo('i0', 'давня.jpg'), photo('i1', 'a.jpg')]);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el.querySelector('.upload-status')!.textContent!.trim()).toBe(
        'Фото оброблено. Придатних: 1.',
      );
    });
  });

  it('keeps the keyboard focus on the upload button while photos are sent', async () => {
    const { fixture, el } = await setup();
    document.body.append(el);
    let done: (i: ImageItem) => void = () => undefined;
    api.uploadImage.mockReturnValue(new Promise((r) => (done = r)));
    const button = el.querySelector<HTMLButtonElement>('button.add-photos')!;
    const picker = vi.spyOn(el.querySelector<HTMLInputElement>('input[type="file"]')!, 'click');

    button.focus();
    choose(el, [jpeg('a.jpg')]);
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    button.click();
    expect(picker).not.toHaveBeenCalled();
    done(photo('i2', 'a.jpg'));
    await settle(fixture);

    expect(document.activeElement).toBe(button);
    button.click();
    expect(picker).toHaveBeenCalledTimes(1);
    el.remove();
  });

  it('stops refreshing when the page is closed', async () => {
    const { fixture } = await setup(draft, [waiting('i1', 'чашка.jpg')]);
    fixture.destroy();
    const calls = api.listImages.mock.calls.length;
    await new Promise((r) => setTimeout(r, 30));
    expect(api.listImages.mock.calls.length).toBe(calls);
  });

  it('starts labeling and shows where to label', async () => {
    const { fixture, el } = await setup();
    api.startLabeling.mockResolvedValue({ ...labeling, done: 0 });

    el.querySelector<HTMLButtonElement>('button.start-labeling')!.click();
    await settle(fixture);

    expect(api.startLabeling).toHaveBeenCalledWith('d1');
    expect(el.textContent).toContain('Розмічається');
    const link = el.querySelector<HTMLAnchorElement>('a.labeling-link')!;
    expect(link.href).toBe(labeling.url);
    expect(link.target).toBe('_blank');
    expect(el.querySelector('.labeling-progress')?.textContent).toContain('Розмічено 0 з 2');
    // Photos are fixed from now on.
    expect(el.querySelector('input[type="file"]')).toBeNull();
  });

  it.each([false, true])(
    'on a public site only the team reaches Label Studio (admin: %s)',
    async (admin) => {
      const { el } = await setup({ ...draft, status: 'Labeling' }, undefined, undefined, {
        site: 'sensepath.example',
        mode: admin ? 'admin' : 'helper',
      });

      expect(el.querySelector('.labeling-team')?.textContent).toContain('команда SensePath');
      expect(el.querySelector('.labeling-progress')).not.toBeNull();
      expect(el.querySelector('a.labeling-link') !== null).toBe(admin);
      expect(el.querySelector('.labeling-tunnel') !== null).toBe(admin);
    },
  );

  it('explains why labeling cannot start yet', async () => {
    const { fixture, el } = await setup();
    api.startLabeling.mockRejectedValue(
      new HttpErrorResponse({ status: 400, error: { code: 'PhotosProcessing' } }),
    );

    el.querySelector<HTMLButtonElement>('button.start-labeling')!.click();
    await settle(fixture);

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('ще обробляються');
  });

  it('shows progress and the admin note while labeling', async () => {
    const { el } = await setup({ ...draft, status: 'Labeling', reviewNote: 'Рамки завеликі' });

    expect(el.querySelector('.labeling-progress')?.textContent).toContain('Розмічено 1 з 2');
    expect(el.querySelector('.review-note')?.textContent).toContain('Рамки завеликі');
  });

  it('sends the labels for review', async () => {
    const { fixture, el } = await setup({ ...draft, status: 'Labeling' });
    document.body.append(el);
    api.submitLabeling.mockResolvedValue(undefined);

    el.querySelector<HTMLButtonElement>('button.submit-labeling[data-voice-confirm]')!.click();
    await settle(fixture);

    expect(api.submitLabeling).toHaveBeenCalledWith('d1');
    expect(el.textContent).toContain('На перевірці');
    expect(el.querySelector('button.submit-labeling')).toBeNull();
    expect(document.activeElement).toBe(el.querySelector('#labeling-title'));
    expect(news.refresh).toHaveBeenCalled();
    el.remove();
  });

  it('says how many photos are left when labeling is not finished', async () => {
    const { fixture, el } = await setup({ ...draft, status: 'Labeling' });
    api.submitLabeling.mockRejectedValue(
      new HttpErrorResponse({
        status: 409,
        error: { code: 'LabelingIncomplete', done: 1, total: 2 },
      }),
    );

    el.querySelector<HTMLButtonElement>('button.submit-labeling')!.click();
    await settle(fixture);

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Розмічено лише 1 з 2');
  });

  it('names the classes no photo shows', async () => {
    const { fixture, el } = await setup({ ...draft, status: 'Labeling' });
    api.submitLabeling.mockRejectedValue(
      new HttpErrorResponse({
        status: 409,
        error: { code: 'ClassWithoutPhotos', classes: ['Гаманець', 'Ключі'] },
      }),
    );

    el.querySelector<HTMLButtonElement>('button.submit-labeling')!.click();
    await settle(fixture);

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Гаманець, Ключі');
  });

  it('says so when nobody has drawn a single box', async () => {
    const { fixture, el } = await setup({ ...draft, status: 'Labeling' });
    api.submitLabeling.mockRejectedValue(
      new HttpErrorResponse({ status: 409, error: { code: 'NoBoxes' } }),
    );

    el.querySelector<HTMLButtonElement>('button.submit-labeling')!.click();
    await settle(fixture);

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('немає жодної рамки');
  });

  it('says so when the dataset does not exist or is not yours', async () => {
    const { el } = await setup(new HttpErrorResponse({ status: 404, error: { code: 'NotFound' } }));
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Не знайдено');
  });

  describe('personal item', () => {
    const knowing = (labels: string[], active: string[], ...others: string[]) => {
      const model = { ...PUBLISHED, labels };
      return { model, models: [model, { ...PUBLISHED, id: 'm2', labels: others }], active };
    };
    beforeEach(() => {
      device.load.mockReset().mockResolvedValue(knowing(['keys'], ['keys']));
    });
    const keys: Dataset = {
      ...draft,
      name: 'Мої ключі',
      kind: 'personal',
      classes: [{ id: 'c3', key: 'keys', name: 'Ключі' }],
    };

    it('is marked ready instead of labeled', async () => {
      const { fixture, el } = await setup(keys);
      expect(el.querySelector('button.start-labeling')).toBeNull();
      api.markPersonalReady.mockResolvedValue({ ...keys, status: 'Ready' });

      el.querySelector<HTMLButtonElement>('button.personal-ready')!.click();
      await settle(fixture);

      expect(api.markPersonalReady).toHaveBeenCalledWith('d1');
      expect(el.querySelector('.personal')?.textContent).toContain('наступного пакета');
      const title = el.querySelector('#personal-title')!;
      expect(document.activeElement).toBe(title);
      expect(el.querySelector(`#${title.getAttribute('aria-describedby')}`)?.textContent).toContain(
        'Готово',
      );
      expect(el.querySelector('input[type="file"]')).toBeNull();
    });

    it.each([
      [knowing(['cup'], ['cup'], 'keys'), 'Установіть модель', '/device/community'],
      [knowing(['cup'], ['cup']), 'Жодна модель', null],
      [knowing(['keys', 'cup'], ['cup']), 'мовчатиме', '/device/model/add/provided'],
    ])('does not promise what the model cannot do', async (chosen, words, link) => {
      device.load.mockResolvedValue(chosen);
      for (const status of ['Draft', 'Ready'] as const) {
        const { fixture, el } = await setup({ ...keys, status }, [], null, { mode: 'user' });
        const note = el.querySelector('.kind-note')!;
        expect(note.textContent).toContain('«Ключі»');
        expect(note.textContent).toContain(words);
        expect(note.querySelector('a')?.getAttribute('href') ?? null).toBe(link);
        expect(el.querySelector('.personal')!.textContent).not.toContain('Пристрій впізнає');
        fixture.destroy();
        TestBed.resetTestingModule();
      }
    });

    it('promises it when the model knows the kind', async () => {
      const { el } = await setup({ ...keys, status: 'Ready' }, [], null, { mode: 'user' });
      expect(el.querySelector('.kind-note')).toBeNull();
      expect(el.querySelector('.personal')!.textContent).toContain('Пристрій впізнає');
    });

    it('opens also when the model is not known', async () => {
      device.load.mockRejectedValue(new Error('down'));
      const { el } = await setup({ ...keys, status: 'Ready' }, [], null, { mode: 'user' });
      expect(el.querySelector('[role="alert"]')).toBeNull();
      expect(el.querySelector('.personal')!.textContent).toContain('якщо його модель знає');
    });

    it('says how many photos it needs', async () => {
      const { fixture, el } = await setup(keys);
      api.markPersonalReady.mockRejectedValue(
        new HttpErrorResponse({ status: 400, error: { code: 'TooFewPhotos' } }),
      );

      el.querySelector<HTMLButtonElement>('button.personal-ready')!.click();
      await settle(fixture);

      expect(el.querySelector('[role="alert"]')?.textContent).toContain('щонайменше 3 різні фото');
    });

    it.each([
      [2, false],
      [3, true],
      [5, true],
      [6, false],
    ])('with %i different photos advises more: %s', async (count, advises) => {
      const photos = Array.from({ length: count }, (_, i) => photo(`i${i}`, `${i}.jpg`));
      const same = { ...photo('again', 'again.jpg'), duplicateOf: 'i0' };
      const { el } = await setup(keys, [...photos, same]);
      expect(el.querySelector('.more-photos') !== null).toBe(advises);
      if (advises) {
        expect(el.querySelector('.more-photos')!.textContent).toContain(`Різних фото: ${count}`);
      }
    });

    it('shows one thing at a time to its owner, and what to do next first', async () => {
      const photos = Array.from({ length: 5 }, (_, i) => photo(`i${i}`, `${i}.jpg`));
      const { fixture, el } = await setup(keys, photos, undefined, { mode: 'user' });
      const shown = (selector: string) =>
        [...el.querySelectorAll<HTMLElement>(selector)].filter((e) => !e.closest('[hidden]'));
      expect(shown('.choices a').map((a) => a.textContent?.trim())).toEqual([
        'Фото предмета',
        'Переглянути фото',
        'Про предмет',
        'Копія на ваш комп’ютер',
      ]);
      expect(shown('button')).toEqual([]);

      await openPart(fixture, 'photos');
      // There are enough photos, so Enter finishes the item and does not ask for more.
      expect(shown('.mat-mdc-unelevated-button').map((b) => b.textContent?.trim())).toEqual([
        'Предмет готовий',
      ]);
      await openPart(fixture, 'list');
      expect(shown('.photos li').length).toBe(4);
      expect(shown('button.more').length).toBe(1);
    });

    it('asks for photos first while there are few of them', async () => {
      const { fixture, el } = await setup(keys, [photo('i1', '1.jpg')], undefined, {
        mode: 'user',
      });
      await openPart(fixture, 'photos');
      expect(el.querySelector('.personal .mat-mdc-unelevated-button')?.className).toContain(
        'add-photos',
      );
    });

    it('can be opened again to change the photos', async () => {
      const { fixture, el } = await setup({ ...keys, status: 'Ready' });
      api.reopenPersonal.mockResolvedValue(keys);

      el.querySelector<HTMLButtonElement>('button.personal-reopen')!.click();
      await settle(fixture);

      expect(api.reopenPersonal).toHaveBeenCalledWith('d1');
      expect(el.querySelector('input[type="file"]')).not.toBeNull();
    });
  });

  it('says which photos are dark or blurry, but sends them all', async () => {
    const { fixture, el } = await setup();
    photoCheck.check.mockResolvedValueOnce('Dark').mockResolvedValueOnce('Blurry');
    api.uploadImage.mockResolvedValue(waiting('i2', 'a.jpg'));
    choose(el, [jpeg('a.jpg'), jpeg('b.jpg'), jpeg('c.jpg')]);
    await settle(fixture);
    expect(api.uploadImage).toHaveBeenCalledTimes(3);
    const hints = [...el.querySelectorAll('.photo-hints[role="status"] li')];
    expect(hints.map((h) => h.textContent?.trim())).toEqual([
      'a.jpg: темно. Увімкніть світло або підійдіть до вікна і зніміть ще раз.',
      'b.jpg: розмито. Протріть камеру, тримайте телефон нерухомо за 30–50 сантиметрів від предмета.',
    ]);

    choose(el, [jpeg('d.jpg')]);
    await settle(fixture);
    expect(el.querySelectorAll('.photo-hints li').length).toBe(0);
  });

  describe('export', () => {
    const said = (el: HTMLElement) => el.querySelector('.export-status')!.textContent!.trim();
    const start = (el: HTMLElement) =>
      el.querySelector<HTMLButtonElement>('button.export-start')!.click();

    it('saves the archive under the name of the dataset and tells each quarter only', async () => {
      const { fixture, el } = await setup();
      const zip = later<Blob | null>();
      exporter.zip.mockReturnValue(zip.promise);

      start(el);
      start(el);
      fixture.detectChanges();
      expect(said(el)).toContain('Не закривайте сторінку');
      expect(exporter.zip).toHaveBeenCalledTimes(1);

      const progress = exporter.zip.mock.calls[0][1] as (done: number, total: number) => void;
      progress(26, 100);
      progress(27, 100);
      fixture.detectChanges();
      expect(said(el)).toContain('26 з 100');

      const blob = new Blob(['zip']);
      zip.resolve(blob);
      await settle(fixture);
      expect(saveFile).toHaveBeenCalledWith(blob, 'sensepath-kukhnia.zip');
      expect(said(el)).toContain('готовий');
    });

    it('says when it did not work and can be tried again', async () => {
      const { fixture, el } = await setup();
      exporter.zip.mockRejectedValue(new Error('offline'));

      start(el);
      await settle(fixture);

      expect(said(el)).toContain('Не вдалося');
      expect(saveFile).not.toHaveBeenCalled();
      start(el);
      expect(exporter.zip).toHaveBeenCalledTimes(2);
    });

    it('stops when the page is left', async () => {
      const { fixture, el } = await setup();
      exporter.zip.mockReturnValue(new Promise(() => undefined));
      start(el);

      fixture.destroy();

      expect((exporter.zip.mock.calls[0][2] as AbortSignal).aborted).toBe(true);
    });

    it('is not offered while there is nothing to take', async () => {
      const { el } = await setup(draft, [waiting('i1', 'чашка.jpg')]);
      expect(el.querySelector('.export')).toBeNull();
    });
  });
});
