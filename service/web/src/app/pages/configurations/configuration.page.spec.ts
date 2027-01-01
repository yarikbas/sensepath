import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { fakeAuth } from '../../../testing/auth';
import { CONFIGURATION, PUBLISHED } from '../../../testing/devices';
import { translocoTesting } from '../../../testing/i18n';
import { OWN, fakeCatalog } from '../../../testing/things';
import { BillingApi } from '../../core/billing/billing-api';
import { AuthService } from '../../core/auth/auth.service';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { ConfigurationDraft } from '../../core/configurations/draft';
import { DevicesApi } from '../../core/devices/devices-api';
import { Configuration, PublishedModel } from '../../core/devices/devices.models';
import { News } from '../../core/news/news.service';
import { Confirm } from '../../core/ui/confirm';
import { Flash } from '../../core/ui/flash';
import { PageVoiceHandler, VoiceControlService } from '../../core/voice/voice-control.service';
import { ConfigurationPage } from './configuration.page';

const MODEL: PublishedModel = { ...PUBLISHED, starter: true, labels: ['keys', 'cup', 'phone'] };
const HOME: Configuration = {
  ...CONFIGURATION,
  things: ['keys', 'cup'],
  items: [{ itemId: 'd1', classKey: 'keys' }],
};

describe('ConfigurationPage', () => {
  const api = {
    configurations: vi.fn(),
    models: vi.fn(async () => [MODEL]),
    createConfiguration: vi.fn(),
    changeConfiguration: vi.fn(),
    deleteConfiguration: vi.fn(),
  };
  const confirm = { choose: vi.fn() };
  const news = { read: vi.fn() };
  let fixture: ComponentFixture<ConfigurationPage>;
  let el: HTMLElement;
  let router: Router;
  let hear: PageVoiceHandler;
  let own = OWN;
  const setPageHandler = vi.fn((handler: PageVoiceHandler) => {
    hear = handler;
    return () => undefined;
  });

  beforeEach(() => {
    own = OWN;
    sessionStorage.clear();
    api.configurations.mockReset().mockResolvedValue([HOME]);
    api.createConfiguration.mockReset().mockResolvedValue({ ...HOME, id: 'c9' });
    api.changeConfiguration
      .mockReset()
      .mockImplementation(async (id: string, body: object) => ({ ...HOME, ...body, id }));
    api.deleteConfiguration.mockReset().mockResolvedValue(undefined);
    confirm.choose.mockReset();
  });

  async function settle() {
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function setup(id = 'c1', begin?: (draft: ConfigurationDraft) => void) {
    TestBed.configureTestingModule({
      imports: [ConfigurationPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: fakeAuth('user') },
        { provide: CatalogApi, useValue: fakeCatalog(own) },
        { provide: DevicesApi, useValue: api },
        { provide: BillingApi, useValue: { account: async () => ({ status: 'active' }) } },
        { provide: Confirm, useValue: confirm },
        { provide: News, useValue: news },
        {
          provide: VoiceControlService,
          useValue: {
            setPageHandler,
            listening: () => true,
            supported: false,
            dictating: () => null,
          },
        },
      ],
    });
    begin?.(TestBed.inject(ConfigurationDraft));
    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(ConfigurationPage);
    fixture.componentRef.setInput('id', id);
    el = fixture.nativeElement as HTMLElement;
    await settle();
  }

  const status = () => el.querySelector('.done')!.textContent.trim();
  const shownPart = () => el.querySelector<HTMLElement>('[id^="part-"]:not([hidden])')?.id ?? null;
  const names = (list: string) =>
    [...el.querySelectorAll(`${list} li button`)].map((b) => b.firstChild!.textContent!.trim());

  async function ask(name: string) {
    const field = el.querySelector<HTMLInputElement>('#thing')!;
    field.value = name;
    field.closest('form')!.dispatchEvent(new Event('submit'));
    await settle();
  }

  async function press(selector: string) {
    el.querySelector<HTMLElement>(selector)!.click();
    await settle();
  }

  it('names what the device cannot look for yet, but not what the model is learning', async () => {
    api.configurations.mockResolvedValue([
      {
        ...HOME,
        things: ['cup', 'umbrella', 'phone'],
        unknown: ['umbrella', 'phone'],
        training: {
          things: ['phone'],
          expectedAt: '2027-01-01T10:00:00Z',
          finishedAt: null,
          demo: false,
        },
      },
    ]);
    await setup();
    const overview = () => el.querySelector('.overview')!.textContent;
    expect(overview()).toContain('Модель вчиться знаходити: Телефон.');
    expect(overview()).toContain('Пристрій ще не вміє шукати: Парасоля.');
    hear('прибери парасолю');
    await settle();
    expect(overview()).not.toContain('не вміє шукати');
  });

  it('puts the thing of the catalogue in the place of the one that was only wanted', async () => {
    api.configurations.mockResolvedValue([
      { ...HOME, things: ['cup'], items: [{ itemId: 'd2', classKey: 'vinyk' }] },
    ]);
    own = OWN.map((d) =>
      d.id === 'd2' ? { ...d, classIds: ['k2'], status: 'Ready' as const } : d,
    );
    await setup();
    expect(names('.inside')).toEqual(['Парасоля', 'Чашка']);
    expect(el.querySelector('.overview')!.textContent).not.toContain('незбережені зміни');
  });

  it('says what is inside, the own things first', async () => {
    await setup();
    expect(el.querySelector('h1')!.textContent).toBe('Дім');
    expect(el.querySelector('.overview')!.textContent).toContain('Готова модель: Речі вдома');
    expect(el.querySelector('.overview')!.textContent).toContain('Речей:\u00a03.');
    expect(names('.inside')).toEqual(['Мої ключі від дачі', 'Ключі', 'Чашка']);
    expect(el.querySelector('a[href^="/device"]')?.textContent).toContain('Далі до мого пристрою');
    expect(hear('перерахуй всі речі')).toBe(
      'У цій конфігурації: Мої ключі від дачі, Ключі, Чашка.',
    );
    expect(hear('чашка')).toBe('Так, Чашка є в цій конфігурації.');
    expect(hear('чи є телефон')).toContain('Ні');
    expect(el.querySelector('.save')).toBeNull();
  });

  it('adds a thing by its name at once and saves it with everything else', async () => {
    await setup();
    await ask('парасолю');
    expect(status()).toBe('Додано: Парасоля. Назвіть ще одну річ або збережіть конфігурацію.');
    expect(el.querySelector<HTMLInputElement>('#thing')!.value).toBe('');
    await ask('парасолю');
    expect(status()).toBe('Парасоля вже є в цій конфігурації.');

    await press('.save');
    expect(api.changeConfiguration).toHaveBeenCalledWith('c1', {
      name: 'Дім',
      modelId: 'm1',
      things: ['keys', 'cup', 'umbrella'],
      items: [{ itemId: 'd1', classKey: 'keys' }],
      changedFrom: HOME.updatedAt,
    });
    expect(el.querySelector('.flash')!.textContent).toContain('Збережено.');
    expect(el.querySelector('.save')).toBeNull();
  });

  it('writes the same answer anew, so that it is said again', async () => {
    await setup();
    const words = () => el.querySelector('.done > span')!;
    await ask('ключі');
    const first = words();
    await ask('ключі');
    expect(words()).not.toBe(first);
    expect(words().textContent).toBe(first.textContent);
  });

  it('asks which one when several fit, and offers an own item when none does', async () => {
    await setup();
    await ask('чашка');
    expect(shownPart()).toBe('part-which');
    // The cup of the catalogue is inside already.
    expect(names('#part-which')).toEqual(['Моя чашка']);
    await press('#part-which li button');
    expect(status()).toContain('Додано: Моя чашка');
    expect(shownPart()).toBe('part-add');

    await ask('каструля');
    expect(shownPart()).toBe('part-missing');
    expect(el.querySelector('#part-missing a')!.getAttribute('href')).toBe(
      '/items/new?name=%D0%BA%D0%B0%D1%81%D1%82%D1%80%D1%83%D0%BB%D1%8F&for=c1&part=kind',
    );
  });

  it('removes a thing from this configuration only', async () => {
    await setup();
    await press('.inside li:nth-child(2) button');
    expect(status()).toBe('Прибрано: Ключі.');
    expect(names('.inside')).toEqual(['Мої ключі від дачі', 'Чашка']);
  });

  it('goes home when the model has to learn, and says that it is a demonstration', async () => {
    await setup();
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const training = {
      things: ['umbrella'],
      expectedAt: new Date(Date.now() + 1000).toISOString(),
      finishedAt: null,
      demo: true,
    };
    api.changeConfiguration.mockResolvedValue({ ...HOME, training });
    await ask('парасоля');
    await press('.save');
    expect(navigate).toHaveBeenCalledWith('/');
    const message = TestBed.inject(Flash).now()!;
    expect(message.key).toBe('configuration.savedLearningDemo');
    expect(message.params).toMatchObject({ name: 'Дім', names: 'Парасоля' });
  });

  it('shows how the training goes, and its end is no news any more', async () => {
    const training = {
      things: ['umbrella'],
      expectedAt: '2026-12-25T10:00:00Z',
      finishedAt: '2026-12-25T10:00:00Z',
      demo: true,
    };
    api.configurations.mockResolvedValue([
      { ...HOME, things: [...HOME.things, 'umbrella'], training },
    ]);
    await setup();
    expect(el.querySelector('.overview')!.textContent).toContain(
      'Модель завершила навчання: Парасоля. Це демонстрація',
    );
    expect(news.read).toHaveBeenCalledWith('c1', '2026-12-25T10:00:00Z');
  });

  it('explains what the selected model finds, with the names in catalogue language', async () => {
    await setup('draft', (draft) => draft.begin('Дача', 'm1', MODEL.labels));
    expect(el.querySelector('.overview')!.textContent).toContain('Ви вибрали модель «Речі вдома».');
    expect(el.querySelector('.overview')!.textContent).toContain(
      'Вона розпізнає 3 види предметів. Повний список: ключі, чашка, телефон.',
    );
  });

  it('gives three examples rather than reciting a long model catalogue', async () => {
    const labels = [...MODEL.labels, ...Array.from({ length: 10 }, (_, i) => 'other-' + i)];
    api.models.mockResolvedValueOnce([{ ...MODEL, labels }]);
    await setup('draft', (draft) => draft.begin('Дача', 'm1', labels));
    const intro = el.querySelector('.overview .intro')!.textContent;
    expect(intro).toContain('Вона розпізнає 13 видів предметів.');
    expect(intro).toContain('ключі, чашка, телефон.');
    expect(intro).not.toContain('other-');
  });

  it('saves a new one under its own address', async () => {
    await setup('draft', (draft) => draft.begin('Дача', 'm1', ['keys']));
    expect(el.querySelector('.overview')!.textContent).not.toContain('Повний список');
    expect(el.querySelector('.overview')!.textContent).toMatch(/Речей:\s*1/);
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    await press('.overview .save');
    expect(api.createConfiguration).toHaveBeenCalledWith({
      name: 'Дача',
      modelId: 'm1',
      things: ['keys'],
      items: [],
    });
    expect(navigate).toHaveBeenCalledWith(['/configurations', 'c9'], { replaceUrl: true });
  });

  it('asks for a name first when there is nothing to go on with', async () => {
    await setup('draft', () => {
      vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    });
    expect(router.navigateByUrl).toHaveBeenCalledWith('/configurations/new', { replaceUrl: true });
  });

  it('changes the name and tells why it could not', async () => {
    await setup();
    api.changeConfiguration.mockRejectedValueOnce(
      new HttpErrorResponse({ status: 409, error: { code: 'ConfigurationNameTaken' } }),
    );
    const field = el.querySelector<HTMLInputElement>('#name')!;
    field.value = 'Дача';
    field.closest('form')!.dispatchEvent(new Event('submit'));
    await settle();
    expect(el.querySelector('[role=alert]')!.textContent).toContain(
      'Конфігурація з такою назвою вже є',
    );
    // The name the server has refused is not shown as the name.
    expect(el.querySelector('h1')!.textContent).toBe('Дім');
    field.value = 'Дача';
    field.closest('form')!.dispatchEvent(new Event('submit'));
    await settle();
    expect(api.changeConfiguration).toHaveBeenLastCalledWith(
      'c1',
      expect.objectContaining({ name: 'Дача' }),
    );
  });

  it('deletes the configuration', async () => {
    await setup();
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    await press('.delete');
    expect(api.deleteConfiguration).toHaveBeenCalledWith('c1');
    expect(navigate).toHaveBeenCalledWith('/configurations');
  });

  it('asks about unsaved changes, except on the way to a photo for it', async () => {
    await setup();
    const page = fixture.componentInstance;
    expect(await page.mayLeave('/device')).toBe(true);
    await ask('парасоля');
    expect(await page.mayLeave('/items/new?name=x')).toBe(true);
    expect(await page.mayLeave('/billing?part=pay')).toBe(true);
    expect(await page.mayLeave('/configurations/c1?part=add')).toBe(true);

    confirm.choose.mockResolvedValueOnce(undefined);
    expect(await page.mayLeave('/device')).toBe(false);
    confirm.choose.mockResolvedValueOnce(true);
    expect(await page.mayLeave('/device')).toBe(true);
    expect(api.changeConfiguration).toHaveBeenCalledTimes(1);

    await ask('телефон');
    confirm.choose.mockResolvedValueOnce(false);
    expect(await page.mayLeave('/device')).toBe(true);
    expect(api.changeConfiguration).toHaveBeenCalledTimes(1);
  });

  it('asks about the unsaved changes of another configuration before opening this one', async () => {
    confirm.choose.mockResolvedValueOnce(true);
    await setup('c1', (draft) => {
      draft.open({ ...HOME, id: 'c2', name: 'Офіс' });
      draft.rename('Офіс 2');
    });

    expect(api.changeConfiguration).toHaveBeenCalledWith(
      'c2',
      expect.objectContaining({ name: 'Офіс 2' }),
    );
    expect(el.querySelector('h1')!.textContent).toBe('Дім');
  });

  it('goes back to the other configuration when the person closes the question', async () => {
    confirm.choose.mockResolvedValueOnce(undefined);
    const navigate = vi.fn(async () => true);
    await setup('c1', (draft) => {
      draft.open({ ...HOME, id: 'c2', name: 'Офіс' });
      draft.rename('Офіс 2');
      vi.spyOn(TestBed.inject(Router), 'navigate').mockImplementation(navigate);
    });

    expect(navigate).toHaveBeenCalledWith(['/configurations', 'c2'], { replaceUrl: true });
    expect(TestBed.inject(ConfigurationDraft).now()?.name).toBe('Офіс 2');
  });

  it('keeps the changes of another configuration when this one is not found', async () => {
    await setup('gone', (draft) => {
      draft.open({ ...HOME, id: 'c2' });
      draft.rename('Офіс 2');
    });

    expect(TestBed.inject(ConfigurationDraft).now()?.name).toBe('Офіс 2');
  });

  it('opens the deletion by voice instead of looking for a thing called so', async () => {
    await setup();
    for (const said of ['видалити конфігурацію', 'прибери цю конфігурацію', 'видали дім']) {
      expect(hear(said)).toBe('');
      await settle();
      expect(shownPart()).toBe('part-delete');
    }
    expect(api.deleteConfiguration).not.toHaveBeenCalled();
    expect(hear('додай ще річ')).toBe('');
    await settle();
    expect(shownPart()).toBe('part-add');
  });

  it('takes the bare name of a thing where it has asked for one, and saves from any part', async () => {
    await setup();
    expect(hear('зберегти конфігурацію')).toContain('Змін немає');
    hear('додай ще річ');
    await settle();
    expect(hear('парасоля')).toBe('');
    await settle();
    expect(status()).toContain('Додано: Парасоля.');
    expect(hear('зберегти конфігурацію')).toBe('');
    await settle();
    expect(api.changeConfiguration).toHaveBeenCalled();
  });

  it('asks for the thing again when a reload has made the page forget it', async () => {
    await setup();
    await router.navigate([], { queryParams: { part: 'missing' } });
    await settle();
    await settle();
    expect(shownPart()).toBe('part-add');
  });

  it('goes to make an own thing by voice as the link does', async () => {
    await setup();
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    expect(hear('додати свій предмет')).toBe('');
    expect(navigate).toHaveBeenLastCalledWith(['/items/new'], { queryParams: { for: 'c1' } });
    hear('додай каструлю');
    await settle();
    expect(shownPart()).toBe('part-missing');
    navigate.mockClear();
    expect(hear('додати свій предмет')).toBe('');
    expect(navigate).toHaveBeenLastCalledWith(['/items/new'], {
      queryParams: { name: 'каструлю', part: 'kind', for: 'c1' },
    });
  });

  it('adds and removes several things named at once', async () => {
    await setup();
    hear('додай парасолю');
    await settle();
    hear('додай парасолю і телефон');
    await settle();
    expect(status()).toContain('Додано: Телефон. Уже були: Парасоля.');
    hear('додай парасолю та телефон');
    await settle();
    expect(status()).toBe('Вони вже є в цій конфігурації: Парасоля, Телефон.');
    hear('прибери парасолю і телефон');
    await settle();
    expect(status()).toBe('Прибрано: Парасоля, Телефон.');
  });

  it('says nothing about the training of what was taken out', async () => {
    const training = { things: ['phone'], expectedAt: '', finishedAt: '2027-01-01T10:00:00Z' };
    api.configurations.mockResolvedValue([
      { ...HOME, things: ['cup', 'phone'], training: { ...training, demo: false } },
    ]);
    await setup();
    const overview = () => el.querySelector('.overview')!.textContent;
    expect(overview()).toContain('Телефон');
    hear('прибери телефон');
    await settle();
    expect(overview()).not.toContain('Телефон');
  });

  it('answers, adds and removes by voice', async () => {
    await setup();
    expect(hear('чи є парасоля')).toBe('Ні. Щоб додати «Парасоля», скажіть «додай».');
    expect(hear('додай')).toBe('');
    await settle();
    expect(status()).toContain('Додано: Парасоля');
    expect(hear('чи є каструля')).toContain('Ні, «каструля» немає в цій конфігурації');
    expect(hear('прибери ключі')).toBe(
      'Таких речей кілька: Мої ключі від дачі, Ключі. Скажіть повну назву.',
    );
    expect(hear('прибери чашку')).toBe('');
    await settle();
    expect(status()).toBe('Прибрано: Чашка.');
    expect(hear('прибери телефон')).toContain('такої речі немає');
    expect(hear('котра година')).toBeNull();
  });
});
