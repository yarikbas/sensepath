import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { Router, provideRouter } from '@angular/router';
import { DatasetFormPage } from './dataset-form.page';
import { AuthService } from '../../core/auth/auth.service';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { Dataset, ObjectClass } from '../../core/catalog/catalog.models';
import { DeviceModel } from '../../core/devices/device-model';
import { PUBLISHED } from '../../../testing/devices';
import { fakeAuth } from '../../../testing/auth';
import { Role } from '../../core/auth/auth.models';
import { translocoTesting } from '../../../testing/i18n';
import { sendForm } from '../../../testing/steps';

const classes: ObjectClass[] = [
  { id: 'c1', key: 'cup', name: 'Чашка', library: true },
  { id: 'c2', key: 'uah-100', name: '100 гривень', library: true },
  { id: 'c3', key: 'my-keys', name: 'Мої ключі', library: false },
];

const kitchen: Dataset = {
  id: 'd1',
  name: 'Кухня',
  description: 'Посуд удома',
  status: 'Draft',
  classes: [{ id: 'c1', key: 'cup', name: 'Чашка' }],
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
};

describe('DatasetFormPage', () => {
  const api = {
    listClasses: vi.fn(),
    getDataset: vi.fn(),
    createDataset: vi.fn(),
    updateDataset: vi.fn(),
    createClass: vi.fn(),
    photoConsent: vi.fn(),
  };

  const device = { load: vi.fn() };
  const model = { ...PUBLISHED, labels: ['cup'] };
  beforeEach(() => {
    device.load.mockReset().mockResolvedValue({ model, models: [model], active: [] });
  });

  async function setup(id?: string, mode: Role = 'helper') {
    Object.values(api).forEach((f) => f.mockReset());
    api.listClasses.mockResolvedValue(classes);
    api.getDataset.mockResolvedValue(kitchen);
    api.photoConsent.mockResolvedValue(null);
    await TestBed.configureTestingModule({
      imports: [DatasetFormPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: CatalogApi, useValue: api },
        { provide: AuthService, useValue: fakeAuth(mode) },
        { provide: DeviceModel, useValue: device },
      ],
    }).compileComponents();
    const router = TestBed.inject(Router);
    vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(DatasetFormPage);
    if (id) {
      fixture.componentRef.setInput('id', id);
    }
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement, router };
  }

  const input = (el: HTMLElement, name: string) =>
    el.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[formControlName="${name}"]`)!;

  function fill(el: HTMLElement, name: string, value: string) {
    const field = input(el, name);
    field.value = value;
    field.dispatchEvent(new Event('input'));
  }

  const checkbox = (el: HTMLElement, label: string) =>
    [...el.querySelectorAll('mat-checkbox')]
      .find((c) => c.textContent?.includes(label))!
      .querySelector('input')!;

  it('groups the library classes apart from the personal ones', async () => {
    const { el } = await setup();
    expect(el.querySelector('h1')?.textContent).toContain('Новий датасет');
    const legends = [...el.querySelectorAll('fieldset legend')].map((l) => l.textContent?.trim());
    expect(legends).toContain('Бібліотека SensePath');
    expect(legends).toContain('Мої класи');
    expect(el.querySelectorAll('mat-checkbox').length).toBe(3);
  });

  it('does not submit without a name and moves focus to it', async () => {
    const { fixture, el } = await setup();
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(api.createDataset).not.toHaveBeenCalled();
    expect(document.activeElement?.getAttribute('formControlName')).toBe('name');
  });

  it('creates a dataset with the chosen classes and opens it', async () => {
    const { fixture, el, router } = await setup();
    api.createDataset.mockResolvedValue({ ...kitchen, id: 'd9' });
    fill(el, 'name', '  Гроші ');
    checkbox(el, '100 гривень').click();
    checkbox(el, 'Мої ключі').click();
    fixture.detectChanges();
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(api.createDataset).toHaveBeenCalledWith({
      name: 'Гроші',
      description: null,
      classIds: ['c2', 'c3'],
      kind: 'training',
    });
    expect(router.navigate).toHaveBeenCalledWith(['/datasets', 'd9'], { queryParams: {} });
  });

  it('edits an existing dataset', async () => {
    const { fixture, el, router } = await setup('d1');
    expect(api.getDataset).toHaveBeenCalledWith('d1');
    expect(el.querySelector('h1')?.textContent).toContain('Редагування датасету');
    expect(input(el, 'name').value).toBe('Кухня');
    expect(input(el, 'description').value).toBe('Посуд удома');
    expect(checkbox(el, 'Чашка').checked).toBe(true);

    api.updateDataset.mockResolvedValue(kitchen);
    checkbox(el, 'Чашка').click();
    fixture.detectChanges();
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();

    expect(api.updateDataset).toHaveBeenCalledWith('d1', {
      name: 'Кухня',
      description: 'Посуд удома',
      classIds: [],
    });
    expect(router.navigate).toHaveBeenCalledWith(['/datasets', 'd1'], { queryParams: {} });
  });

  it('adds a personal class on the spot and selects it', async () => {
    const { fixture, el } = await setup();
    api.createClass.mockResolvedValue({
      id: 'c4',
      key: 'wallet',
      name: 'Гаманець',
      library: false,
    });
    fill(el, 'className', 'Гаманець');
    fill(el, 'classKey', 'wallet');
    el.querySelector<HTMLButtonElement>('button.add-class')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.createClass).toHaveBeenCalledWith({ key: 'wallet', name: 'Гаманець' });
    expect(checkbox(el, 'Гаманець').checked).toBe(true);
    expect(el.querySelector('.class-status')?.textContent).toContain('Клас «Гаманець» додано');
  });

  it('makes the key itself when the person leaves it empty', async () => {
    const { fixture, el } = await setup();
    api.createClass.mockResolvedValue({ id: 'c4', key: 'x', name: 'x', library: false });
    fill(el, 'className', "Бабусин в'язаний гаманець №2");
    el.querySelector<HTMLButtonElement>('button.add-class')!.click();
    await fixture.whenStable();
    expect(api.createClass).toHaveBeenCalledWith({
      key: 'babusyn-viazanyi-hamanets-2',
      name: "Бабусин в'язаний гаманець №2",
    });
  });

  it('explains why a class could not be added', async () => {
    const { fixture, el } = await setup();
    api.createClass.mockRejectedValue(
      new HttpErrorResponse({ status: 409, error: { code: 'ClassKeyTaken' } }),
    );
    fill(el, 'className', 'Чашка');
    fill(el, 'classKey', 'cup');
    el.querySelector<HTMLButtonElement>('button.add-class')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.class-error')?.textContent).toContain('Клас із таким ключем уже є');
  });

  const groups = (el: HTMLElement) =>
    [...el.querySelectorAll('fieldset.classes')].map((f) => ({
      legend: f.querySelector('legend')!.textContent!.trim(),
      classes: [...f.querySelectorAll('mat-checkbox')].map((c) => c.textContent!.trim()),
    }));

  it('keeps the kinds that the model of the device does not know apart', async () => {
    const { el } = await setup(undefined, 'user');
    expect(groups(el)).toEqual([
      { legend: 'Модель вашого пристрою це знає', classes: ['Чашка'] },
      { legend: 'Модель вашого пристрою цього ще не знає', classes: ['100 гривень', 'Мої ключі'] },
    ]);
    expect(el.querySelector('.unknown-kinds')!.textContent).toContain('не потрапить у пакет');
  });

  it('shows the kinds also without the model of the device', async () => {
    device.load.mockRejectedValue(new Error('down'));
    const { el } = await setup(undefined, 'user');
    expect(groups(el).map((g) => g.legend)).toEqual(['Бібліотека SensePath', 'Мої класи']);
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('does not ask for the device in the helper mode', async () => {
    await setup();
    expect(device.load).not.toHaveBeenCalled();
  });

  it('explains when the dataset can no longer be changed', async () => {
    const { fixture, el } = await setup('d1');
    api.updateDataset.mockRejectedValue(
      new HttpErrorResponse({ status: 409, error: { code: 'DatasetLocked' } }),
    );
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('уже не чернетка');
  });

  it('creates a personal item for a device user, without speaking of datasets', async () => {
    const { fixture, el, router } = await setup(undefined, 'user');
    expect(el.querySelector('h1')?.textContent).toContain('Завантажити власний предмет');
    expect(el.querySelector('.new-class')).toBeNull();
    expect(el.querySelector('a[href="/device/model/add"]')).not.toBeNull();
    expect(el.querySelector('a[href="/datasets/starter"]')).toBeNull();
    api.createDataset.mockResolvedValue({ ...kitchen, id: 'd7', kind: 'personal' });
    expect(el.querySelector('.kind-hint')?.textContent).toContain('щонайменше 3 фото');
    fill(el, 'name', 'Мої ключі');
    checkbox(el, 'Мої ключі').click();
    fixture.detectChanges();
    await sendForm(fixture);

    expect(api.createDataset).toHaveBeenCalledWith({
      name: 'Мої ключі',
      description: null,
      classIds: ['c3'],
      kind: 'personal',
    });
    expect(router.navigate).toHaveBeenCalledWith(['/datasets', 'd7'], {
      queryParams: { part: 'photos' },
    });
  });
});
