import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { EVALUATION, MODEL } from '../../../testing/training';
import { translocoTesting } from '../../../testing/i18n';
import { AuthService } from '../../core/auth/auth.service';
import { ClassNameList, ClassNames } from '../../core/catalog/class-names';
import { TrainingApi } from '../../core/training/training-api';
import { ModelEvaluation, TrainedModel } from '../../core/training/training.models';
import { Confirm } from '../../core/ui/confirm';
import { ModelPage } from './model.page';

describe('ModelPage', () => {
  const api = {
    model: vi.fn(),
    rename: vi.fn(),
    share: vi.fn(),
    unshare: vi.fn(),
    publish: vi.fn(),
    unpublish: vi.fn(),
  };
  const confirm = { ask: vi.fn() };
  const classNames = { load: vi.fn() };

  async function setup(
    model: TrainedModel = MODEL,
    {
      admin = false,
      evaluation = EVALUATION as ModelEvaluation | null,
      displayName = 'Олег',
      names = new ClassNameList(),
    } = {},
  ) {
    Object.values(api).forEach((call) => call.mockReset());
    api.model.mockResolvedValue({ model, evaluation });
    classNames.load.mockReset().mockResolvedValue(names);
    confirm.ask.mockReset().mockResolvedValue(true);
    await TestBed.configureTestingModule({
      imports: [ModelPage, translocoTesting()],
      providers: [
        { provide: TrainingApi, useValue: api },
        { provide: Confirm, useValue: confirm },
        { provide: ClassNames, useValue: classNames },
        {
          provide: AuthService,
          useValue: { hasAnyRole: () => admin, user: () => ({ displayName }) },
        },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ModelPage);
    fixture.componentRef.setInput('id', 'm1');
    const settle = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    await settle();
    await settle();
    const el = fixture.nativeElement as HTMLElement;
    const type = (name: string, value: string) => {
      const field = el.querySelector<HTMLInputElement>(`[name=${name}]`)!;
      field.value = value;
      field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input'));
    };
    const press = async (selector: string) => {
      el.querySelector<HTMLButtonElement>(selector)!.click();
      await settle();
    };
    return { el, type, press };
  }

  it('starts with words, then F1, precision and recall, then advice', async () => {
    const { el } = await setup();

    expect(el.querySelector('h1')!.textContent).toContain('Гривні, версія 3');
    expect(el.textContent).toContain('Знаходить приблизно 8 з 10 речей.');
    const numbers = [...el.querySelectorAll('.numbers > div')].map((d) => d.textContent!);
    expect(numbers[0]).toContain('82%');
    expect(numbers[1]).toContain('90%');
    expect(numbers[2]).toContain('75%');
    expect(el.querySelector('.advice')!.textContent).toContain('uah-500');
    expect(el.querySelector('.unchecked')!.textContent).toContain('uah-1000');
  });

  it('shows every thing, the weakest first, and what it is taken for', async () => {
    const { el } = await setup();

    const rows = [...el.querySelectorAll('.items tbody tr')].map((r) =>
      r.textContent!.replace(/\s+/g, ' '),
    );
    expect(rows[0]).toContain('uah-500');
    expect(rows[0]).toContain('56%');
    expect(rows[0]).toContain('9 з 20');
    expect(rows[0]).toContain('9 з 12');
    expect(rows[1]).toContain('uah-100');
    expect(rows[2]).toContain('не перевірено');
    expect(el.querySelector('.confusions')!.textContent).toContain(
      'uah-500: називає «uah-100», разів: 2',
    );
  });

  it('calls the things of an own model by the names the owner gave them', async () => {
    const names = new ClassNameList(new Map([['uah-500', 'П’ятсот']]));
    const { el } = await setup(MODEL, { names });

    expect(classNames.load).toHaveBeenCalledWith({ own: true });
    expect(el.querySelector('.items tbody th')!.textContent).toContain('П’ятсот');
  });

  it('does not call the things of somebody else by own names', async () => {
    await setup({ ...MODEL, mine: false }, { admin: true });

    expect(classNames.load).toHaveBeenCalledWith({ own: false });
  });

  it('shows mAP and what another threshold would give', async () => {
    const { el } = await setup();

    const expert = el.querySelector('.expert')!;
    expect(expert.textContent).toContain('55% (mAP@0.75)');
    expect(expert.textContent).toContain('Найвищий F1 (83%) був би з порогом 40%');
    expect(expert.querySelector('tr.best th')!.textContent).toContain('40%');
  });

  it('keeps the threshold of now when another one is not better', async () => {
    const curve = [0.4, 0.5, 0.6].map((threshold) => ({ threshold, found: 45, named: 50 }));
    const { el } = await setup(MODEL, { evaluation: { ...EVALUATION, curve } });

    expect(el.querySelector('tr.best th')!.textContent).toContain('50%');
  });

  it('says why an old model has no details', async () => {
    const { el } = await setup(MODEL, { evaluation: null });

    expect(el.querySelector('.old')!.textContent).toContain('Детальних показників немає');
    expect(el.querySelector('.numbers')!.textContent).toContain('82%');
    expect(el.querySelector('table')).toBeNull();
  });

  it('shares with the signature the owner wrote, and takes it back', async () => {
    const { el, type, press } = await setup();
    expect(el.querySelector<HTMLInputElement>('[name=author]')!.value).toBe('Олег');
    api.share.mockResolvedValue({
      ...MODEL,
      author: 'Майстер',
      sharedAt: '2026-12-22T12:00:00Z',
    });
    api.unshare.mockResolvedValue(MODEL);

    type('author', ' Майстер ');
    await press('.share button[type=submit][data-voice-confirm]');
    expect(api.share).toHaveBeenCalledWith('m1', 'Майстер');
    expect(el.querySelector('.state')!.textContent).toContain('Доступна всім з 22 груд. 2026');
    expect(el.querySelector('[role=status]')!.textContent).toContain('із вашим підписом');

    await press('button.unshare');
    expect(api.unshare).toHaveBeenCalledWith('m1');
    expect(el.querySelector('.state')!.textContent).toContain('лише ви');
  });

  it('does not offer an email as the signature', async () => {
    const { el } = await setup(MODEL, { displayName: 'someone@example.com' });

    expect(el.querySelector<HTMLInputElement>('[name=author]')!.value).toBe('');
  });

  it('explains why a signature is refused', async () => {
    const { el, press } = await setup();
    api.share.mockRejectedValue(
      new HttpErrorResponse({ status: 400, error: { code: 'InvalidAuthor' } }),
    );

    await press('.share button[type=submit]');

    expect(el.querySelector('[role=alert]')!.textContent).toContain('без пошти');
  });

  it('lets the owner change the name and the purpose', async () => {
    const { el, type, press } = await setup();
    api.rename.mockResolvedValue({ ...MODEL, name: 'Каса', purpose: 'General' });

    type('name', 'Каса');
    type('purpose', 'General');
    await press('.rename button[type=submit]');

    expect(api.rename).toHaveBeenCalledWith('m1', 'Каса', 'General');
    expect(el.querySelector('h1')!.textContent).toContain('Каса, версія 3');
  });

  it('lets an admin publish, but leaves the name and the sharing to the owner', async () => {
    const { el, press } = await setup({ ...MODEL, mine: false }, { admin: true });
    api.publish.mockResolvedValue({ ...MODEL, mine: false, published: true });
    expect(el.querySelector('form')).toBeNull();
    expect(el.querySelector('.state')!.textContent).toContain('лише власник');

    await press('button.publish[data-voice-confirm]');

    expect(api.publish).toHaveBeenCalledWith('m1');
    expect(el.querySelector('button.unpublish')).not.toBeNull();
  });

  it('takes a model from everybody only after a second question', async () => {
    const { press } = await setup({ ...MODEL, published: true }, { admin: true });
    api.unpublish.mockResolvedValue(MODEL);

    confirm.ask.mockResolvedValue(false);
    await press('button.unpublish');
    expect(confirm.ask).toHaveBeenCalledWith(
      expect.objectContaining({ params: { name: 'Гривні', version: 3 } }),
    );
    expect(api.unpublish).not.toHaveBeenCalled();

    confirm.ask.mockResolvedValue(true);
    await press('button.unpublish');
    expect(api.unpublish).toHaveBeenCalledWith('m1');
  });

  it('does not offer publishing to the owner, and warns about a missing OAK blob', async () => {
    const { el } = await setup({ ...MODEL, hasBlob: false });

    expect(el.querySelector('button.publish')).toBeNull();
    expect(el.querySelector('.state')!.textContent).toContain('лише з вебкамерою');
  });
});
