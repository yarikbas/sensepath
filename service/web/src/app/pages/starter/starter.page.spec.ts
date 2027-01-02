import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { StarterPage } from './starter.page';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { Starter, StarterPhoto } from '../../core/catalog/catalog.models';
import { translocoTesting } from '../../../testing/i18n';

const starter: Starter = {
  datasetId: 's1',
  name: 'Побутові речі',
  description: null,
  ready: true,
  photos: 421,
  classes: [
    { id: 'c1', key: 'cup', name: 'Чашка', photos: 51, previewUrl: 'http://storage/cup.thumb' },
    { id: 'c2', key: 'keys', name: 'Ключі', photos: 38, previewUrl: 'http://storage/keys.thumb' },
  ],
};

const photo: StarterPhoto = {
  id: 'p1',
  thumbnailUrl: 'http://storage/p1.thumb',
  classIds: ['c2', 'c1'],
  source: 'Open Images V7',
  author: 'Jane Doe',
  page: 'https://www.flickr.com/photos/1',
  license: 'CC BY 2.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/2.0/',
};

describe('StarterPage', () => {
  const api = { starter: vi.fn(), starterPhotos: vi.fn() };

  async function setup(answer: Starter | HttpErrorResponse = starter) {
    Object.values(api).forEach((f) => f.mockReset());
    if (answer instanceof HttpErrorResponse) {
      api.starter.mockRejectedValue(answer);
    } else {
      api.starter.mockResolvedValue(answer);
    }
    api.starterPhotos.mockResolvedValue({ items: [photo], total: 1 });
    await TestBed.configureTestingModule({
      imports: [StarterPage, translocoTesting()],
      providers: [provideRouter([]), { provide: CatalogApi, useValue: api }],
    }).compileComponents();
    const fixture = TestBed.createComponent(StarterPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('shows every class with a photo and the number of photos', async () => {
    const { el } = await setup();
    const cards = [...el.querySelectorAll('.classes li')];
    expect(cards.map((c) => c.textContent)).toEqual([
      expect.stringContaining('Чашка'),
      expect.stringContaining('Ключі'),
    ]);
    expect(cards[0].textContent).toContain('51 фото');
    expect(cards[0].querySelector('img')?.getAttribute('src')).toBe('http://storage/cup.thumb');
  });

  it('names the author and the licence of every photo on request', async () => {
    const { fixture, el } = await setup();
    expect(api.starterPhotos).not.toHaveBeenCalled();
    el.querySelector<HTMLButtonElement>('button.show-credits')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    const credit = el.querySelector('.credits li')!;
    expect(credit.textContent).toContain('Jane Doe');
    expect(credit.querySelector('img')?.getAttribute('alt')).toBe('Ключі, Чашка');
    expect([...credit.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      'https://www.flickr.com/photos/1',
      'https://creativecommons.org/licenses/by/2.0/',
    ]);
  });

  it('shows the credits page by page and keeps the button after a failure', async () => {
    const { fixture, el } = await setup();
    const press = async () => {
      el.querySelector<HTMLButtonElement>('button.show-credits')!.click();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    api.starterPhotos.mockResolvedValueOnce({ items: [photo], total: 2 });
    await press();
    expect(el.querySelector('button.show-credits')?.textContent).toContain('Показати ще');

    api.starterPhotos.mockRejectedValueOnce(new HttpErrorResponse({ status: 503 }));
    await press();
    expect(el.querySelector('[role="alert"]')).not.toBeNull();
    expect(el.querySelectorAll('.credits li')).toHaveLength(1);

    api.starterPhotos.mockResolvedValueOnce({ items: [{ ...photo, id: 'p2' }], total: 2 });
    await press();
    expect(el.querySelectorAll('.credits li')).toHaveLength(2);
    expect(el.querySelector('button.show-credits')).toBeNull();
    expect(api.starterPhotos.mock.calls).toEqual([[1], [2], [2]]);
  });

  it('says when the photos are still being prepared', async () => {
    const { el } = await setup({ ...starter, ready: false });
    expect(el.textContent).toContain('ще готується');
    expect(el.querySelector('.classes')).toBeNull();
  });

  it('says when there is no ready-made dataset', async () => {
    const { el } = await setup(new HttpErrorResponse({ status: 404 }));
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('каталогу немає');
  });
});
