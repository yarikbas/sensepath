import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { Dataset, ObjectClass } from '../../core/catalog/catalog.models';
import { translocoTesting } from '../../../testing/i18n';
import { SetFormPage } from './set-form.page';

const CUP: ObjectClass = { id: 'c1', key: 'cup', name: 'Чашка', library: true };
const UMBRELLA: ObjectClass = { id: 'c2', key: 'parasolia', name: 'Парасоля', library: false };

describe('SetFormPage', () => {
  const api = {
    listClasses: vi.fn(),
    starter: vi.fn(),
    getDataset: vi.fn(),
    createClass: vi.fn(),
    createDataset: vi.fn(),
    updateDataset: vi.fn(),
  };

  async function setup(id?: string) {
    Object.values(api).forEach((f) => f.mockReset());
    api.listClasses.mockResolvedValue([CUP, UMBRELLA]);
    api.starter.mockResolvedValue({ classes: [{ ...CUP, photos: 50, previewUrl: 'data:,' }] });
    api.getDataset.mockResolvedValue({
      id: 'd1',
      name: 'Кухня',
      description: 'Стара',
      classes: [CUP],
    } as Partial<Dataset>);
    api.createDataset.mockResolvedValue({ id: 'd9' });
    api.updateDataset.mockResolvedValue({ id: 'd1' });
    TestBed.configureTestingModule({
      imports: [SetFormPage, translocoTesting()],
      providers: [provideRouter([]), { provide: CatalogApi, useValue: api }],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(SetFormPage);
    fixture.componentRef.setInput('id', id);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();
    };
    await settle();
    const type = (selector: string, value: string) => {
      const field = el.querySelector<HTMLInputElement>(selector)!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
    };
    const press = async (selector: string) => {
      el.querySelector<HTMLElement>(selector)!.click();
      await settle();
    };
    return { el, type, press, navigate, settle };
  }

  const NAME = 'input[formControlName=name]';

  it('puts things of the catalogue and own ones into one dataset', async () => {
    const { el, type, press, navigate } = await setup();
    expect(el.querySelector('.thing')!.textContent).toContain('50 фото');
    type(NAME, ' Кухня ');
    await press('input[data-class=cup]');
    await press('.chip input');
    expect(el.querySelector('.save-bar')!.textContent).toContain('Чашка, Парасоля');
    await press('button.save');
    expect(api.createDataset).toHaveBeenCalledWith({
      name: 'Кухня',
      description: null,
      classIds: ['c1', 'c2'],
      kind: 'training',
    });
    expect(navigate).toHaveBeenCalledWith(['/datasets', 'd9']);
  });

  it('adds an own thing by its name alone', async () => {
    const { el, type, press } = await setup();
    api.createClass.mockResolvedValue({ id: 'c3', key: 'okuliary', name: 'Окуляри' });
    type('.thing-field', 'Окуляри');
    await press('button.add-thing');
    expect(api.createClass).toHaveBeenCalledWith({ key: 'okuliary', name: 'Окуляри' });
    expect(el.querySelector('.save-bar')!.textContent).toContain('Окуляри');
  });

  it('waits for a thing that is still being added', async () => {
    const { el, type, settle } = await setup();
    let answer!: (thing: ObjectClass) => void;
    api.createClass.mockReturnValue(new Promise<ObjectClass>((resolve) => (answer = resolve)));
    type(NAME, 'Дім');
    type('.thing-field', 'Окуляри');
    el.querySelector<HTMLElement>('button.add-thing')!.click();
    el.querySelector<HTMLElement>('button.save')!.click();
    answer({ id: 'c3', key: 'okuliary', name: 'Окуляри', library: false });
    await vi.waitFor(() => expect(api.createDataset).toHaveBeenCalledOnce());
    await settle();
    expect(api.createDataset.mock.calls[0][0].classIds).toEqual(['c3']);
    expect(el.querySelector('[role=alert]')).toBeNull();
  });

  it('takes the name that was written but not added', async () => {
    const { type, press, settle } = await setup();
    api.createClass.mockResolvedValue({ id: 'c3', key: 'okuliary', name: 'Окуляри' });
    type(NAME, 'Кухня');
    await press('input[data-class=cup]');
    type('.thing-field', 'Окуляри');
    await press('button.save');
    await settle();
    expect(api.createDataset.mock.calls[0][0].classIds).toEqual(['c1', 'c3']);
  });

  it('makes no dataset without the thing that could not be added', async () => {
    const { el, type, press, settle } = await setup();
    api.createClass.mockRejectedValue(new HttpErrorResponse({ status: 503 }));
    type(NAME, 'Кухня');
    await press('input[data-class=cup]');
    type('.thing-field', 'Окуляри');
    await press('button.add-thing');
    await press('button.save');
    await settle();
    expect(api.createDataset).not.toHaveBeenCalled();
    expect(el.querySelector('[role=alert]')).not.toBeNull();
    expect(document.activeElement).toBe(el.querySelector('.thing-field'));
  });

  it('chooses the thing of the catalogue when it is there already', async () => {
    const { el, type, press } = await setup();
    type('.thing-field', 'чашка');
    await press('button.add-thing');
    expect(api.createClass).not.toHaveBeenCalled();
    expect(el.querySelector<HTMLInputElement>('input[data-class=cup]')!.checked).toBe(true);
    expect(el.querySelector('.added')!.textContent).toContain('вже є в каталозі');
  });

  it('asks for a name and for at least one thing', async () => {
    const { el, type, press } = await setup();
    await press('button.save');
    expect(document.activeElement).toBe(el.querySelector(NAME));
    type(NAME, 'Кухня');
    await press('button.save');
    expect(el.querySelector('[role=alert]')!.textContent).toContain('хоча б одну річ');
    expect(document.activeElement).toBe(el.querySelector('input[type=search]'));
    expect(api.createDataset).not.toHaveBeenCalled();
    await press('input[data-class=cup]');
    expect(el.querySelector('[role=alert]')).toBeNull();
  });

  it('finds a thing in the catalogue', async () => {
    const { el, type, settle } = await setup();
    type('input[type=search]', 'парасоля');
    await settle();
    expect(el.querySelector('.thing')).toBeNull();
    expect(el.querySelector('.nothing')!.textContent).toContain('«парасоля»');
  });

  it('changes a dataset and keeps its description', async () => {
    const { press, navigate } = await setup('d1');
    await press('.chip input');
    await press('button.save');
    expect(api.updateDataset).toHaveBeenCalledWith('d1', {
      name: 'Кухня',
      description: 'Стара',
      classIds: ['c1', 'c2'],
    });
    expect(navigate).toHaveBeenCalledWith(['/datasets', 'd1']);
  });
});
