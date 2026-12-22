import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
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
  const api = { starter: vi.fn(), starterPhotos: vi.fn(), copyStarter: vi.fn() };

  async function setup(answer: Starter | HttpErrorResponse = starter) {
    Object.values(api).forEach((f) => f.mockReset());
    if (answer instanceof HttpErrorResponse) {
      api.starter.mockRejectedValue(answer);
    } else {
      api.starter.mockResolvedValue(answer);
    }
    api.starterPhotos.mockResolvedValue([photo]);
    await TestBed.configureTestingModule({
      imports: [StarterPage, translocoTesting()],
      providers: [provideRouter([]), { provide: CatalogApi, useValue: api }],
    }).compileComponents();
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(StarterPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, router };
  }

  const submit = (el: HTMLElement) =>
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));

  it('shows every class with a photo and the number of photos', async () => {
    const { el } = await setup();
    const cards = [...el.querySelectorAll('.classes li')];
    expect(cards.map((c) => c.textContent)).toEqual([
      expect.stringContaining('Чашка'),
      expect.stringContaining('Ключі'),
    ]);
    expect(cards[0].textContent).toContain('Фото: 51');
    expect(cards[0].querySelector('img')?.getAttribute('src')).toBe('http://storage/cup.thumb');
  });

  it('takes all classes by default and opens the new dataset', async () => {
    const { fixture, el, router } = await setup();
    api.copyStarter.mockResolvedValue({ id: 'd9' });
    submit(el);
    await fixture.whenStable();
    expect(api.copyStarter).toHaveBeenCalledWith({
      name: 'Побутові речі',
      classIds: ['c1', 'c2'],
    });
    expect(router.navigate).toHaveBeenCalledWith(['/datasets', 'd9']);
  });

  it('takes only the chosen classes under the given name', async () => {
    const { fixture, el } = await setup();
    api.copyStarter.mockResolvedValue({ id: 'd9' });
    el.querySelector<HTMLInputElement>('.classes mat-checkbox input')!.click();
    const name = el.querySelector<HTMLInputElement>('[formControlName="name"]')!;
    name.value = ' Ключі вдома ';
    name.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    submit(el);
    await fixture.whenStable();
    expect(api.copyStarter).toHaveBeenCalledWith({ name: 'Ключі вдома', classIds: ['c2'] });
  });

  it('asks for at least one class', async () => {
    const { fixture, el } = await setup();
    el.querySelectorAll<HTMLInputElement>('.classes mat-checkbox input').forEach((c) => c.click());
    submit(el);
    await fixture.whenStable();
    fixture.detectChanges();
    expect(api.copyStarter).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('хоча б один клас');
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

  it('says when the photos are still being prepared', async () => {
    const { el } = await setup({ ...starter, ready: false });
    expect(el.textContent).toContain('ще готується');
    expect(el.querySelector('form')).toBeNull();
  });

  it('says when there is no ready-made dataset', async () => {
    const { el } = await setup(new HttpErrorResponse({ status: 404 }));
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('немає готового датасету');
  });
});
