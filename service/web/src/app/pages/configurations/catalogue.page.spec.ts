import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { translocoTesting } from '../../../testing/i18n';
import { fakeCatalog } from '../../../testing/things';
import { DevicesApi } from '../../core/devices/devices-api';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { PageVoiceHandler, VoiceControlService } from '../../core/voice/voice-control.service';
import { CataloguePage } from './catalogue.page';

describe('CataloguePage', () => {
  let hear: PageVoiceHandler;

  async function setup() {
    TestBed.configureTestingModule({
      imports: [CataloguePage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: CatalogApi, useValue: fakeCatalog() },
        {
          provide: DevicesApi,
          useValue: { models: async () => [{ labels: ['umbrella', 'phone', 'cup'] }] },
        },
        {
          provide: VoiceControlService,
          useValue: {
            supported: false,
            setPageHandler: (handler: PageVoiceHandler) => {
              hear = handler;
              return () => undefined;
            },
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(CataloguePage);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const ask = (name: string) => {
      el.querySelector<HTMLInputElement>('#thing')!.value = name;
      el.querySelector('form')!.dispatchEvent(new Event('submit'));
      fixture.detectChanges();
      return el.querySelector('.answer')!.textContent;
    };
    return { fixture, el, ask };
  }

  it('answers yes or no', async () => {
    const { el, ask } = await setup();
    expect(ask('парасолька')).toContain('Так, є: Парасоля.');
    expect(ask('смартфон')).toContain('Так, є: Телефон.');
    expect(el.querySelector('.own')).toBeNull();
    // The own things of the person are not the catalogue.
    expect(ask('віник')).toContain('«віник» у каталозі немає');
    expect(el.querySelector('.own')!.getAttribute('href')).toContain('/items/new?name=');
  });

  it('says which things no ready model can find yet', async () => {
    const { ask } = await setup();
    expect(ask('ключі')).toContain('ще не вміють знаходити: Ключі.');
    expect(ask('чашка')).not.toContain('ще не вміють');
  });

  it('takes the answer away with the question, and asks for a name', async () => {
    const { fixture, el, ask } = await setup();
    ask('віник');
    el.querySelector('#thing')!.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el.querySelector('.answer')!.textContent.trim()).toBe('');
    expect(el.querySelector('.own')).toBeNull();
    ask(' ');
    expect(el.querySelector('[role="alert"]')!.textContent).toBe('Напишіть назву речі.');
  });

  it('shows the whole list only when asked', async () => {
    const { fixture, el } = await setup();
    expect(el.querySelector('.names')).toBeNull();
    el.querySelector<HTMLElement>('.all')!.click();
    fixture.detectChanges();
    expect([...el.querySelectorAll('.names li')].map((li) => li.textContent)).toEqual([
      'Ключі',
      'Парасоля',
      'Телефон',
      'Чашка',
    ]);
  });

  it('writes the answer anew when asked again, so that it is said again', async () => {
    const { fixture, el } = await setup();
    const words = () => {
      fixture.detectChanges();
      return el.querySelector('.answer > span')!;
    };
    hear('чи є чашка');
    const first = words();
    hear('чи є чашка');
    expect(words()).not.toBe(first);
    expect(words().textContent).toBe(first.textContent);
  });

  it('hears the question', async () => {
    const { fixture, el } = await setup();
    expect(hear('чи є у вас чашка')).toBe('');
    fixture.detectChanges();
    expect(el.querySelector('.answer')!.textContent).toContain('Так, є: Чашка');
    expect(hear('додай ключі')).toBe('');
    fixture.detectChanges();
    expect(el.querySelector('.answer')!.textContent).toContain('Додати можна у своїй конфігурації');
    expect(hear('чашка')).toBe('');
    fixture.detectChanges();
    expect(el.querySelector('.answer')!.textContent).toContain('Так, є: Чашка');
    expect(hear('прибери чашку')).toBeNull();
    expect(hear('погода')).toBeNull();
  });
});
