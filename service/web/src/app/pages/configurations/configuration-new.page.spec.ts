import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { fakeAuth } from '../../../testing/auth';
import { CONFIGURATION, PUBLISHED } from '../../../testing/devices';
import { translocoTesting } from '../../../testing/i18n';
import { sendForm } from '../../../testing/steps';
import { fakeCatalog } from '../../../testing/things';
import { AuthService } from '../../core/auth/auth.service';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { ConfigurationDraft } from '../../core/configurations/draft';
import { Confirm } from '../../core/ui/confirm';
import { DevicesApi } from '../../core/devices/devices-api';
import { ConfigurationNewPage } from './configuration-new.page';

describe('ConfigurationNewPage', () => {
  const starter = { ...PUBLISHED, id: 's1', starter: true, labels: ['keys', 'cup'] };

  async function setup(names: string[] = []) {
    sessionStorage.clear();
    const api = {
      models: async () => [PUBLISHED, starter],
      configurations: async () => names.map((name) => ({ ...CONFIGURATION, name })),
    };
    TestBed.configureTestingModule({
      imports: [ConfigurationNewPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: fakeAuth('user') },
        { provide: CatalogApi, useValue: fakeCatalog() },
        { provide: DevicesApi, useValue: api },
      ],
    });
    const fixture = TestBed.createComponent(ConfigurationNewPage);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('offers a free name and starts with everything the chosen model knows', async () => {
    const { fixture, el } = await setup(['Моя конфігурація']);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    expect(el.querySelector<HTMLInputElement>('input')!.value).toBe('Моя конфігурація 2');
    await sendForm(fixture);
    const [first] = el.querySelectorAll('.models li');
    expect(first.textContent).toContain('Речі вдома');
    expect(first.textContent).toContain('Знаходить: ключі, чашка.');
    first.querySelector('button')!.click();
    expect(TestBed.inject(ConfigurationDraft).now()).toEqual({
      id: null,
      name: 'Моя конфігурація 2',
      modelId: 's1',
      things: ['keys', 'cup'],
      items: [],
    });
    expect(navigate).toHaveBeenLastCalledWith(['/configurations', 'draft'], { replaceUrl: true });
  });

  it('asks about another configuration that is not saved before starting a new one', async () => {
    const { fixture, el } = await setup();
    const draft = TestBed.inject(ConfigurationDraft);
    draft.begin('Дача', 's1', ['keys']);
    const choose = vi.spyOn(TestBed.inject(Confirm), 'choose').mockResolvedValue(undefined);
    await sendForm(fixture);
    el.querySelector<HTMLButtonElement>('.models li button')!.click();
    await new Promise((r) => setTimeout(r));

    expect(choose).toHaveBeenCalled();
    expect(draft.now()?.name).toBe('Дача');
  });

  it('does not take a name that another configuration has', async () => {
    const { fixture, el } = await setup(['Дім']);
    const field = el.querySelector<HTMLInputElement>('input')!;
    field.value = 'дім ';
    field.dispatchEvent(new Event('input'));
    await sendForm(fixture);
    expect(el.querySelector('mat-error')!.textContent).toContain('з такою назвою вже є');
  });
});
