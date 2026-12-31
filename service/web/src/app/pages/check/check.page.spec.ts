import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { CatalogApi } from '../../core/catalog/catalog-api';
import { Box, CheckPhoto, CheckSummary } from '../../core/catalog/catalog.models';
import { translocoTesting } from '../../../testing/i18n';
import { CheckPage } from './check.page';

const BOX: Box = { classId: 'c1', x: 0.1, y: 0.1, width: 0.5, height: 0.5 };
const PHOTO: CheckPhoto = {
  id: 'p1',
  downloadUrl: 'data:,',
  width: 640,
  height: 480,
  classId: 'c1',
  classes: [
    { id: 'c2', key: 'cup', name: 'Чашка', library: true },
    { id: 'c1', key: 'mobilka', name: 'Мобілка', library: false },
  ],
  boxes: [BOX],
  check: 'Waiting',
  refusal: null,
  refusalNote: null,
};

describe('CheckPage', () => {
  const api = {
    nextPhoto: vi.fn(),
    checkedPhoto: vi.fn(),
    checkSummary: vi.fn(),
    decide: vi.fn(),
    correctClass: vi.fn(),
  };

  async function setup(
    photo: CheckPhoto | null = PHOTO,
    id?: string,
    summary: Partial<CheckSummary> = { waiting: 12 },
  ) {
    Object.values(api).forEach((f) => f.mockReset().mockResolvedValue(undefined));
    api.nextPhoto.mockResolvedValueOnce(photo).mockResolvedValue({ ...PHOTO, id: 'p2' });
    api.checkedPhoto.mockResolvedValue(photo);
    api.checkSummary.mockResolvedValue(summary);
    TestBed.configureTestingModule({
      imports: [CheckPage, translocoTesting()],
      providers: [provideRouter([]), { provide: CatalogApi, useValue: api }],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(CheckPage);
    fixture.componentRef.setInput('id', id);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    const settle = async () => {
      for (let i = 0; i < 4; i++) {
        await fixture.whenStable();
        await new Promise((r) => setTimeout(r));
      }
      fixture.detectChanges();
    };
    await settle();
    const press = async (selector: string) => {
      el.querySelector<HTMLElement>(selector)!.click();
      await settle();
    };
    const type = async (selector: string, value: string) => {
      const field = el.querySelector<HTMLInputElement>(selector)!;
      field.value = value;
      field.dispatchEvent(new Event('input'));
      await settle();
    };
    const said = () => el.querySelector('[role=status]')!.textContent!;
    return { el, press, type, said, navigate };
  }

  it('asks to outline what the owner took the photo for, and the other things too', async () => {
    const { el } = await setup();
    expect(el.querySelector('h1')!.textContent).toContain('Мобілка');
    expect(el.textContent).toContain('Чекають ще 12 фото');
    const things = [...el.querySelectorAll('.choose')].map((b) => b.textContent!.trim());
    expect(things[0]).toContain('Мобілка');
    expect(things[1]).toContain('Чашка');
  });

  it('sends the boxes and shows the next photo', async () => {
    const { press, said } = await setup();
    await press('button.send');
    expect(api.correctClass).not.toHaveBeenCalled();
    expect(api.decide).toHaveBeenCalledWith('p1', { boxes: [BOX] });
    expect(api.nextPhoto).toHaveBeenCalledTimes(2);
    expect(said()).toContain('наступне фото');
  });

  it('gives the thing its proper name first; the boxes follow the class', async () => {
    const { press, type } = await setup();
    api.correctClass.mockResolvedValue({ id: 'lib', key: 'phone', name: 'Телефон', library: true });
    await type('.correct input', ' Телефон ');
    await press('button.send');
    expect(api.correctClass).toHaveBeenCalledWith('p1', 'c1', { key: 'telefon', name: 'Телефон' });
    expect(api.decide).toHaveBeenCalledWith('p1', { boxes: [{ ...BOX, classId: 'lib' }] });
  });

  it('sends nothing without a box', async () => {
    const { el, press } = await setup({ ...PHOTO, boxes: [] });
    await press('button.send');
    expect(api.decide).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Спершу обведіть річ');
  });

  it('refuses a photo with a reason; "other" needs words', async () => {
    const { el, press, type } = await setup();
    await press('button.refuse');
    await press('button.send-refusal');
    expect(el.querySelector('[role=alert]')!.textContent).toContain('Виберіть');
    await press('input[value=Other]');
    await press('button.send-refusal');
    expect(api.decide).not.toHaveBeenCalled();
    await type('textarea', 'Це чохол');
    await press('button.send-refusal');
    expect(api.decide).toHaveBeenCalledWith('p1', { refusal: 'Other', note: 'Це чохол' });
  });

  it('says sorry and gives another photo when somebody was faster', async () => {
    const { press, said } = await setup();
    api.decide.mockRejectedValue(
      new HttpErrorResponse({ status: 409, error: { code: 'PhotoTaken' } }),
    );
    await press('button.send');
    expect(said()).toContain('Вибачте');
    expect(api.nextPhoto).toHaveBeenCalledTimes(2);
  });

  it('keeps the boxes when sending fails', async () => {
    const { el, press } = await setup();
    api.decide.mockRejectedValue(new HttpErrorResponse({ status: 503 }));
    await press('button.send');
    expect(el.querySelector('[role=alert]')).not.toBeNull();
    expect(el.querySelectorAll('.box').length).toBe(1);
  });

  it('takes the checked photo away when the next one does not come, and asks for it again', async () => {
    const { el, press, said } = await setup();
    api.nextPhoto.mockRejectedValueOnce(new HttpErrorResponse({ status: 503 }));
    await press('button.send');
    expect(el.querySelector('button.send')).toBeNull();
    expect(said()).toContain('Перевірку збережено');
    expect(el.querySelector('[role=alert]')).not.toBeNull();
    await press('button.retry');
    expect(el.querySelector('button.send')).not.toBeNull();
    expect(el.querySelector('[role=alert]')).toBeNull();
    expect(api.decide).toHaveBeenCalledTimes(1);
  });

  it('shows another photo instead of this one', async () => {
    const { press } = await setup();
    await press('button.skip');
    expect(api.nextPhoto).toHaveBeenLastCalledWith('p1');
  });

  it('says when everything is checked', async () => {
    const { el } = await setup(null);
    expect(el.querySelector('.empty h1')!.textContent).toContain('Усе перевірено');
  });

  it('does not promise a next photo after the last one', async () => {
    const { press, said } = await setup();
    api.nextPhoto.mockReset().mockResolvedValue(null);
    await press('button.send');
    expect(said()).toContain('Перевірку збережено');
    expect(said()).not.toContain('наступне');
  });

  it('does not say that all is checked while the own photos wait for somebody else', async () => {
    const { el } = await setup(null, undefined, { waiting: 0, ownWaiting: 4 });
    expect(el.querySelector('.empty h1')!.textContent).toContain('Для вас фото немає');
    expect(el.querySelector('.empty')!.textContent).toContain('Чекають лише ваші фото: 4');
  });

  it('corrects an own decision and goes back to the history', async () => {
    const { el, press, navigate } = await setup(
      { ...PHOTO, check: 'Refused', refusal: 'Unclear', boxes: [] },
      'p1',
    );
    expect(el.querySelector<HTMLInputElement>('input[value=Unclear]')!.checked).toBe(true);
    await press('input[value=TooSmall]');
    await press('button.send-refusal');
    expect(api.decide).toHaveBeenCalledWith('p1', { refusal: 'TooSmall', note: null });
    expect(navigate).toHaveBeenCalledWith(['/labeling/history']);
    expect(api.nextPhoto).not.toHaveBeenCalled();
  });
});
