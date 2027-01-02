import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { fakeAuth } from '../../../testing/auth';
import { CONFIGURATION, PUBLISHED } from '../../../testing/devices';
import { translocoTesting } from '../../../testing/i18n';
import { AuthService } from '../../core/auth/auth.service';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { Dataset, ImageItem } from '../../core/catalog/catalog.models';
import { ConfigurationDraft } from '../../core/configurations/draft';
import { DevicesApi } from '../../core/devices/devices-api';
import { PHOTO_CHECK, PhotoFlaw } from '../../core/photos/photo-check';
import { IMAGE_POLL_MS, PHOTO_WAIT_MS } from '../../core/photos/poll';
import { Confirm } from '../../core/ui/confirm';
import { ItemPage } from './item.page';

const ITEM: Dataset = {
  id: 'd1',
  name: 'Мої ключі',
  description: null,
  status: 'Draft',
  classes: [{ id: 'k1', key: 'keys', name: 'Ключі' }],
  createdAt: '2026-12-25T10:00:00Z',
  updatedAt: '2026-12-25T10:00:00Z',
  kind: 'personal',
};

const photo = (name = 'IMG_1.jpg') => new File(['abc'], name, { type: 'image/jpeg' });

describe('ItemPage', () => {
  let images: ImageItem[];
  let consent: string | null;
  let flaw: PhotoFlaw | 'Unreadable' | null;
  let flawOf: ((file: File) => PhotoFlaw | null) | null;
  const confirm = { ask: vi.fn(async () => true), choose: vi.fn() };
  /** What becomes of the photos after they have been cleaned. */
  let cleaned: (image: ImageItem) => ImageItem;

  const image = (fileName: string, status: ImageItem['status'] = 'Processed') =>
    ({ id: fileName, fileName, status, duplicateOf: null, rejection: null }) as ImageItem;

  const api = {
    getDataset: vi.fn(),
    listImages: vi.fn(async () => (images = images.map(cleaned))),
    photoConsent: async () => consent,
    givePhotoConsent: async () => '2026-12-25T10:00:00Z',
    uploadImage: vi.fn(async (_id: string, file: File) => {
      const sent = image(file.name, 'Uploaded');
      images = [...images, sent];
      return sent;
    }),
    deleteImage: vi.fn(async (_id: string, id: string) => {
      images = images.filter((i) => i.id !== id);
    }),
    markPersonalReady: vi.fn(async () => ({ ...ITEM, status: 'Ready' })),
    reopenPersonal: vi.fn(async () => ITEM),
    deleteDataset: vi.fn(async () => undefined),
  };
  const devices = {
    models: vi.fn(async () => [{ ...PUBLISHED, labels: ['keys'] }]),
    configurations: vi.fn(async () => [CONFIGURATION]),
  };

  beforeEach(() => {
    sessionStorage.clear();
    images = [];
    consent = '2026-12-01T10:00:00Z';
    flaw = null;
    flawOf = null;
    confirm.ask.mockClear().mockResolvedValue(true);
    cleaned = (i) => ({ ...i, status: 'Processed' });
    api.getDataset.mockReset().mockResolvedValue(ITEM);
    [api.uploadImage, api.markPersonalReady, api.deleteImage].forEach((f) => f.mockClear());
  });

  async function setup(configuration?: string) {
    TestBed.configureTestingModule({
      imports: [ItemPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: fakeAuth('user') },
        { provide: CatalogApi, useValue: api },
        { provide: DevicesApi, useValue: devices },
        {
          provide: PHOTO_CHECK,
          useValue: { check: async (file: File) => (flawOf ? flawOf(file) : flaw) },
        },
        { provide: IMAGE_POLL_MS, useValue: 1 },
        { provide: PHOTO_WAIT_MS, useValue: 50 },
        { provide: Confirm, useValue: confirm },
      ],
    });
    const draft = TestBed.inject(ConfigurationDraft);
    if (configuration) {
      draft.begin('Дача', 'm1', ['keys']);
    }
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const navigateByUrl = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ItemPage);
    fixture.componentRef.setInput('id', 'd1');
    fixture.componentRef.setInput('for', configuration);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r, 5));
      fixture.detectChanges();
    };
    await settle();
    const press = async (selector: string) => {
      el.querySelector<HTMLElement>(selector)!.click();
      await settle();
    };
    const send = async (...files: File[]) => {
      const input = el.querySelector<HTMLInputElement>('input[type=file]')!;
      Object.defineProperty(input, 'files', { value: files, configurable: true });
      input.dispatchEvent(new Event('change'));
      await settle();
    };
    const now = () => el.querySelector('.now')!.textContent.replace(/\s+/g, ' ').trim();
    return { el, fixture, draft, navigate, navigateByUrl, press, send, now, settle };
  }

  it('asks for the photos one side after another and says what each should show', async () => {
    const { el, send, now } = await setup();
    expect(now()).toContain('Фото 1 з 6: спереду Покладіть річ на стіл');
    expect(el.querySelector('.finish')).toBeNull();
    await send(photo());
    expect(api.uploadImage.mock.calls[0][1].name).toBe('front.jpg');
    expect(now()).toContain('Додано фото: спереду. Фото 2 з 6: ззаду Переверніть річ');
  });

  it('is ready by itself after the last photo', async () => {
    images = ['front', 'back', 'left', 'right', 'top'].map((side) => image(`${side}.jpg`));
    const { el, send } = await setup();
    await send(photo());
    expect(api.markPersonalReady).toHaveBeenCalledWith('d1');
    expect(el.querySelector('h2')!.textContent).toBe('Предмет збережено');
    expect(el.querySelector('#ready-text')!.textContent).toContain('перевіряйте на дотик');
  });

  it('takes several photos at once, in their order, and can stop at three', async () => {
    const { el, send, press, now } = await setup();
    await send(photo('a.jpg'), photo('b.jpg'), photo('c.jpg'));
    expect(api.uploadImage.mock.calls.map(([, file]) => file.name)).toEqual([
      'front.jpg',
      'back.jpg',
      'left.jpg',
    ]);
    expect(now()).toContain('Додано фото: спереду, ззаду, зліва.');
    await press('.finish');
    expect(api.markPersonalReady).toHaveBeenCalled();
    expect(el.querySelector('h2')!.textContent).toBe('Предмет збережено');
  });

  it('asks about a dark photo before sending it', async () => {
    flaw = 'Dark';
    const { send, press, now } = await setup();
    await send(photo());
    expect(now()).toContain('Фото темне');
    expect(api.uploadImage).not.toHaveBeenCalled();
    await press('.keep');
    expect(api.uploadImage).toHaveBeenCalledTimes(1);
    expect(now()).toContain('Фото 2 з 6');
  });

  it('asks again for a side whose photo did not count', async () => {
    images = ['front', 'back', 'left', 'right', 'top'].map((side) => image(`${side}.jpg`));
    const { send, now } = await setup();
    cleaned = (i) =>
      i.fileName === 'place.jpg'
        ? { ...i, status: 'Processed', duplicateOf: 'front.jpg' }
        : { ...i, status: 'Processed' };
    await send(photo());
    expect(api.markPersonalReady).not.toHaveBeenCalled();
    expect(now()).toContain('Фото на звичному місці таке саме, як спереду. Зробіть інше.');
    expect(now()).toContain('Фото 6 з 6');
  });

  it('looks at every one of several photos and asks about the doubtful one', async () => {
    const { send, press, now } = await setup();
    flawOf = (file) => (file.name === 'b.jpg' ? 'Blurry' : null);
    await send(photo('a.jpg'), photo('b.jpg'), photo('c.jpg'));
    expect(api.uploadImage).toHaveBeenCalledTimes(1);
    expect(now()).toContain('Додано фото: спереду.');
    expect(now()).toContain('розмите');

    await press('.keep');
    expect(api.uploadImage.mock.calls.map(([, file]) => file.name)).toEqual([
      'front.jpg',
      'back.jpg',
      'left.jpg',
    ]);
  });

  it('sends the rest after another photo is chosen instead of the doubtful one', async () => {
    const { send, now } = await setup();
    flawOf = (file) => (file.name === 'a.jpg' ? 'Dark' : null);
    await send(photo('a.jpg'), photo('b.jpg'));
    expect(api.uploadImage).not.toHaveBeenCalled();
    await send(photo('new.jpg'));
    expect(api.uploadImage).toHaveBeenCalledTimes(2);
    expect(now()).toContain('Фото 3 з 6');
  });

  it('says which photos were added when sending breaks off', async () => {
    const { el, send, now } = await setup();
    const upload = api.uploadImage.getMockImplementation()!;
    api.uploadImage.mockImplementationOnce(upload).mockRejectedValueOnce(new Error('cut'));
    await send(photo('a.jpg'), photo('b.jpg'));
    expect(now()).toContain('Додано фото: спереду.');
    expect(el.querySelector('[role=alert]')).not.toBeNull();
  });

  it('does not wait for the cleaning for ever', async () => {
    images = ['front', 'back', 'left', 'right', 'top'].map((side) => image(`${side}.jpg`));
    cleaned = (i) => i;
    const { send, now, settle } = await setup();
    await send(photo());
    await new Promise((r) => setTimeout(r, 80));
    await settle();
    expect(now()).toContain('довше, ніж зазвичай');
    expect(api.markPersonalReady).not.toHaveBeenCalled();
  });

  it('finishes the thing even when the person has left the page', async () => {
    images = ['front', 'back', 'left', 'right', 'top'].map((side) => image(`${side}.jpg`));
    let isClean = false;
    cleaned = (i) => (isClean ? { ...i, status: 'Processed' } : i);
    const { send, fixture } = await setup();
    await send(photo());
    fixture.destroy();
    isClean = true;
    await new Promise((r) => setTimeout(r, 20));
    expect(api.markPersonalReady).toHaveBeenCalledWith('d1');
  });

  it('refuses a photo that cannot be opened instead of calling it added', async () => {
    flaw = 'Unreadable';
    const { send, now } = await setup();
    await send(photo());
    expect(api.uploadImage).not.toHaveBeenCalled();
    expect(now()).toContain('Це фото пошкоджене');
    expect(now()).toContain('Фото 1 з 6');
  });

  it('says at once that a photo did not count, and after the page is opened anew', async () => {
    cleaned = (i) => ({ ...i, status: 'Rejected', rejection: 'TooSmall' });
    const { send, now, settle } = await setup();
    await send(photo());
    await send(photo());
    await settle();
    expect(now()).toContain('Фото спереду не підійшло. Зображення замале');
    expect(now()).toContain('Фото 1 з 6');
    TestBed.resetTestingModule();
    const again = await setup();
    // Two photos of the side were refused, and one reason is enough.
    expect(again.now().split('Фото спереду не підійшло. Зображення замале')).toHaveLength(2);
  });

  it('refuses a file that is not a photo', async () => {
    const { send, now } = await setup();
    await send(new File(['x'], 'text.pdf', { type: 'application/pdf' }));
    expect(api.uploadImage).not.toHaveBeenCalled();
    expect(now()).toContain('JPEG');
  });

  it('asks for the consent first, in short', async () => {
    consent = null;
    const { el, press } = await setup();
    expect(el.querySelector('.pick')).toBeNull();
    expect(el.querySelector('.consent ul')).toBeNull();
    await press('.details');
    expect(el.querySelector('.consent ul')!.textContent).toContain('розмиваємо знайдені обличчя');
    await press('.refuse');
    expect(el.querySelector('.refused')!.textContent).toContain('Без згоди додати фото не можна');
    await press('.give-consent');
    expect(el.querySelector('.pick')).not.toBeNull();
  });

  it('says honestly that no model knows this kind', async () => {
    const broom = {
      ...ITEM,
      status: 'Ready',
      classes: [{ id: 'x', key: 'vinyk', name: 'Віник' }],
    };
    api.getDataset.mockResolvedValue(broom);
    const { el } = await setup();
    const text = () => el.querySelector('#ready-text')!.textContent;
    expect(text()).toContain('ще не вміє шукати цю річ');
    expect(text()).toContain('Додайте її в конфігурацію');
  });

  it('leads to the configuration it is in and does not ask to add it there again', async () => {
    api.getDataset.mockResolvedValue({
      ...ITEM,
      status: 'Ready',
      classes: [{ id: 'x', key: 'vinyk', name: 'Віник' }],
    });
    devices.configurations.mockResolvedValueOnce([
      { ...CONFIGURATION, items: [{ itemId: 'd1', classKey: 'vinyk' }] },
    ]);
    const { el } = await setup();
    expect(el.querySelector('h2:not([id])')).toBeNull();
    expect(el.querySelector('#ready-text')!.textContent).toContain('Модель навчиться сама');
    const link = el.querySelector('.in a')!;
    expect(link.textContent!.trim()).toBe('Відкрити конфігурацію «Дім»');
    expect(link.getAttribute('href')).toBe('/configurations/c1');
    expect(el.querySelector('.add-to li')).toBeNull();
  });

  it('goes back to the configuration that waits for it, or into one of the others', async () => {
    api.getDataset.mockResolvedValue({ ...ITEM, status: 'Ready' });
    const { el } = await setup('draft');
    expect(el.querySelector('.back-to')!.getAttribute('href')).toBe('/configurations/draft');
    TestBed.resetTestingModule();
    sessionStorage.clear();

    const { draft, navigate, press } = await setup();
    await press('.add-to button');
    expect(draft.now()!.items).toContainEqual({ itemId: 'd1', classKey: 'keys' });
    expect(navigate).toHaveBeenCalledWith(['/configurations', 'c1']);
  });

  it('lets the person replace a photo', async () => {
    images = ['front', 'back', 'left', 'right', 'top', 'place'].map((s) => image(`${s}.jpg`));
    api.getDataset.mockResolvedValue({ ...ITEM, status: 'Ready' });
    const { press, now } = await setup();
    await press('.reopen');
    expect(now()).toContain('Усі фото є');
    confirm.ask.mockResolvedValueOnce(false);
    await press('.taken li:nth-child(2) button');
    expect(api.deleteImage).not.toHaveBeenCalled();
    await press('.taken li:nth-child(2) button');
    expect(api.deleteImage).toHaveBeenCalledWith('d1', 'back.jpg');
    expect(now()).toContain('Прибрано фото: ззаду. Фото 2 з 6: ззаду');
  });

  it('deletes the thing for good', async () => {
    const { navigateByUrl, press } = await setup();
    await press('.delete');
    expect(api.deleteDataset).toHaveBeenCalledWith('d1');
    expect(navigateByUrl).toHaveBeenCalledWith('/items');
  });

  it('needs no photos for any such thing', async () => {
    api.getDataset.mockResolvedValue({ ...ITEM, kind: 'wanted' });
    const { el } = await setup();
    expect(el.textContent).toContain('Фото для неї збираємо ми');
    expect(el.querySelector('.pick')).toBeNull();
    expect(el.querySelector('.add-to button')!.textContent).toContain('Дім');
  });

  it('gives the thing of the catalogue once it is there', async () => {
    const { el, draft, press } = await (async () => {
      api.getDataset.mockResolvedValue({
        ...ITEM,
        kind: 'wanted',
        status: 'Ready',
        classes: [{ id: 'k2', key: 'umbrella', name: 'Парасоля' }],
      });
      devices.configurations.mockResolvedValueOnce([
        CONFIGURATION,
        { ...CONFIGURATION, id: 'c2', name: 'Дача', things: ['umbrella'], items: [] },
      ]);
      return setup();
    })();
    expect(el.textContent).toContain('Фото таких речей уже є в каталозі сайту');
    expect(el.querySelector('.in a')!.textContent).toContain('Дача');

    await press('.add-to button');

    expect(draft.now()!.things).toContain('umbrella');
    expect(draft.now()!.items).toEqual(CONFIGURATION.items);
    await press('.delete');
    expect(draft.now()!.things).toContain('umbrella');
  });

  it('does not lose the changes of another configuration without asking', async () => {
    api.getDataset.mockResolvedValue({ ...ITEM, status: 'Ready' });
    const { draft, navigate, press } = await setup();
    draft.begin('Дача', 'm1', ['cup']);

    confirm.choose.mockResolvedValueOnce(undefined);
    await press('.add-to button');
    expect([draft.now()!.name, navigate.mock.calls.length]).toEqual(['Дача', 0]);

    confirm.choose.mockResolvedValueOnce(false);
    await press('.add-to button');
    expect(draft.now()!.id).toBe('c1');
  });

  it('waits only for the configuration it was made for', async () => {
    api.getDataset.mockResolvedValue({ ...ITEM, status: 'Ready' });
    const { el, fixture, settle } = await setup('draft');
    fixture.componentRef.setInput('for', 'c7');
    await settle();
    expect(el.querySelector('.back-to')).toBeNull();
  });
});
