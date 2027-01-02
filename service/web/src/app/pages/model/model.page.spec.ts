import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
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
  };
  const confirm = { ask: vi.fn() };
  const classNames = { load: vi.fn() };

  async function setup(
    model: TrainedModel = MODEL,
    {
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
        provideRouter([]),
        { provide: TrainingApi, useValue: api },
        { provide: Confirm, useValue: confirm },
        { provide: ClassNames, useValue: classNames },
        {
          provide: AuthService,
          useValue: { user: () => ({ displayName }) },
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
      await settle();
    };
    return { el, type, press };
  }

  it('says in words and in two numbers how good it is', async () => {
    const { el } = await setup();

    expect(el.querySelector('h1')!.textContent).toContain('Гривні, версія 3');
    expect(el.textContent).toContain('Знаходить приблизно 8 з 10 речей.');
    const scores = [...el.querySelectorAll('app-quality-meter')].map((d) => d.textContent!);
    expect(scores[0]).toContain('90%');
    expect(scores[0]).toContain('70%');
    expect(scores[1]).toContain('75%');
    expect(scores[1]).toContain('50%');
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
    await setup({ ...MODEL, mine: false });

    expect(classNames.load).toHaveBeenCalledWith({ own: false });
  });

  it('shows mAP and what another threshold would give', async () => {
    const { el } = await setup();

    const expert = el.querySelector('.expert')!;
    expect(expert.textContent).toContain('55%');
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
    expect(el.querySelector('.scores')!.textContent).toContain('90%');
    expect(el.querySelector('table')).toBeNull();
  });

  it('releases with the signature the owner wrote, and takes it back', async () => {
    const { el, type, press } = await setup();
    expect(el.querySelector<HTMLInputElement>('[name=author]')!.value).toBe('Олег');
    api.share.mockResolvedValue({
      ...MODEL,
      published: true,
      author: 'Майстер',
      sharedAt: '2026-12-22T12:00:00Z',
    });
    api.unshare.mockResolvedValue(MODEL);

    type('author', ' Майстер ');
    await press('.share button[type=submit]');
    expect(api.share).toHaveBeenCalledWith('m1', 'Майстер');
    expect(el.querySelector('.release')!.textContent).toContain('22 грудня');
    expect(el.querySelector('[role=status]')!.textContent).toContain('можуть вибрати всі');

    await press('button.unshare');
    expect(api.unshare).toHaveBeenCalledWith('m1');
    expect(el.querySelector('app-model-badge')!.textContent).toContain('Можна випустити');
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

  it('does not let a weak model out, and says what would help', async () => {
    const { el } = await setup({ ...MODEL, goodEnough: false });

    expect(el.querySelector('form.share')).toBeNull();
    const release = el.querySelector('.release')!;
    expect(release.textContent).toContain('uah-500');
    expect(release.querySelector('a')!.getAttribute('href')).toBe('/datasets/d1');
  });

  it('tells the owner why an admin took the model down', async () => {
    const { el } = await setup({ ...MODEL, takenDownReason: 'Плутає 100 і 500 гривень' });

    expect(el.querySelector('.taken-down')!.textContent).toContain('Плутає 100 і 500 гривень');
    expect(el.querySelector('form.share')).toBeNull();
  });

  it('leaves the name and the release to the owner', async () => {
    const { el } = await setup({ ...MODEL, mine: false, published: true });
    expect(el.querySelector('form')).toBeNull();
  });

  it('warns that the camera of the device cannot run it', async () => {
    const { el } = await setup({ ...MODEL, hasBlob: false });
    expect(el.querySelector('.works')!.textContent).toContain('вебкамер');
  });
});
