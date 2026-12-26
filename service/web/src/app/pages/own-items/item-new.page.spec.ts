import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { fakeAuth } from '../../../testing/auth';
import { translocoTesting } from '../../../testing/i18n';
import { sendForm } from '../../../testing/steps';
import { fakeCatalog } from '../../../testing/things';
import { AuthService } from '../../core/auth/auth.service';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { ConfigurationDraft } from '../../core/configurations/draft';
import { DevicesApi } from '../../core/devices/devices-api';
import { Flash } from '../../core/ui/flash';
import { ItemNewPage } from './item-new.page';

describe('ItemNewPage', () => {
  const api = {
    ...fakeCatalog(),
    createClass: vi.fn(async (body: object) => ({ ...body, id: 'new', library: false })),
    createDataset: vi.fn(async () => ({ id: 'd9' })),
  };

  async function setup(name = '', configuration?: string) {
    sessionStorage.clear();
    api.createDataset.mockClear();
    TestBed.configureTestingModule({
      imports: [ItemNewPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: fakeAuth('user') },
        { provide: CatalogApi, useValue: api },
        { provide: DevicesApi, useValue: {} },
      ],
    });
    const draft = TestBed.inject(ConfigurationDraft);
    if (configuration) {
      draft.begin('Дім', 'm1', ['keys']);
    }
    const fixture = TestBed.createComponent(ItemNewPage);
    fixture.componentRef.setInput('for', configuration);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const field = el.querySelector<HTMLInputElement>('input')!;
    field.value = name;
    field.dispatchEvent(new Event('input'));
    await sendForm(fixture);
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const navigateByUrl = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const choose = async (what: 'mine' | 'any') => {
      el.querySelector<HTMLElement>(`button.${what}`)!.click();
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    return { fixture, el, draft, navigate, navigateByUrl, choose };
  }

  it('makes the very thing of the person and goes on to its photos', async () => {
    const { el, draft, navigate, choose } = await setup('Ключі від авто', 'draft');
    expect(el.querySelector('.alike')!.textContent).toContain('Мої ключі від дачі');
    await choose('mine');
    expect(api.createDataset).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Ключі від авто', classIds: ['k1'], kind: 'personal' }),
    );
    expect(draft.now()!.items).toEqual([{ itemId: 'd9', classKey: 'keys' }]);
    expect(navigate).toHaveBeenCalledWith(['/items', 'd9'], {
      queryParams: { for: 'draft' },
      replaceUrl: true,
    });
  });

  it('records any such thing and returns to the configuration', async () => {
    const { draft, navigate, choose } = await setup('Каструля', 'draft');
    await choose('any');
    expect(api.createDataset).toHaveBeenCalledWith(expect.objectContaining({ kind: 'wanted' }));
    expect(draft.now()!.items).toEqual([{ itemId: 'd9', classKey: 'kastrulia' }]);
    expect(navigate).toHaveBeenCalledWith(['/configurations', 'draft'], { replaceUrl: true });
  });

  it('takes any such thing from the catalogue when it is there', async () => {
    const { el, draft, choose } = await setup('парасолька', 'draft');
    expect(el.textContent).toContain('Така вже є в каталозі: Парасоля');
    await choose('any');
    expect(api.createDataset).not.toHaveBeenCalled();
    expect(draft.now()!.things).toEqual(['keys', 'umbrella']);
  });

  it('says what comes next when no configuration waits for the thing', async () => {
    const { navigateByUrl, choose } = await setup('Каструля');
    await choose('any');
    expect(TestBed.inject(Flash).now()?.key).toBe('items.anySaved');
    expect(navigateByUrl).toHaveBeenCalledWith('/items', { replaceUrl: true });
  });

  it('warns about a name that the person has given already', async () => {
    const { el } = await setup('мої ключі від дачі');
    expect(el.querySelector('mat-error')!.textContent).toContain('у вас уже є');
  });
});
