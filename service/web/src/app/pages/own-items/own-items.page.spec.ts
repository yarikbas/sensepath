import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { translocoTesting } from '../../../testing/i18n';
import { OWN, fakeCatalog } from '../../../testing/things';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { OwnItemsPage } from './own-items.page';

describe('OwnItemsPage', () => {
  async function setup(own = OWN) {
    TestBed.configureTestingModule({
      imports: [OwnItemsPage, translocoTesting()],
      providers: [provideRouter([]), { provide: CatalogApi, useValue: fakeCatalog(own) }],
    });
    const fixture = TestBed.createComponent(OwnItemsPage);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('lists the things of the person with what each of them lacks', async () => {
    const el = await setup();
    const rows = [...el.querySelectorAll('.own li')].map((li) => [
      li.querySelector('a')!.getAttribute('href'),
      li.querySelector('p')!.textContent,
    ]);
    expect(rows).toEqual([
      ['/items/d2', 'Будь-яка така річ. Фото збираємо ми.'],
      ['/items/d1', 'Фото є.'],
      ['/items/d3', 'Ще бракує фото.'],
    ]);
  });

  it('shows a thing by its own photo when there is one', async () => {
    const el = await setup([{ ...OWN[0], cover: '/photo.webp' }, OWN[2]]);
    const [withPhoto, without] = el.querySelectorAll('.own li');
    expect(withPhoto.querySelector('img')!.getAttribute('src')).toBe('/photo.webp');
    expect(withPhoto.querySelector('img')!.alt).toBe('');
    expect(without.querySelector('img')).toBeNull();
    expect(without.querySelector('app-icon')).not.toBeNull();
  });

  it('says when the catalogue has got such a thing', async () => {
    const el = await setup([{ ...OWN[1], status: 'Ready' }]);
    expect(el.querySelector('.own li p')!.textContent).toBe('Така вже є в каталозі.');
  });

  it('explains what they are for when there are none', async () => {
    const el = await setup([]);
    expect(el.querySelector('.empty')!.textContent).toContain('Своїх предметів ще немає');
    expect(el.querySelector('.mat-mdc-unelevated-button')!.getAttribute('href')).toBe('/items/new');
  });
});
