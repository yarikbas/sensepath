import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TrainingApi } from '../../core/training/training-api';
import { TrainedModel } from '../../core/training/training.models';
import { translocoTesting } from '../../../testing/i18n';
import { MODEL } from '../../../testing/training';
import { AdminModelsPage } from './admin-models.page';

const RELEASED: TrainedModel = { ...MODEL, mine: false, published: true, author: 'Олена' };
const DOWN: TrainedModel = { ...RELEASED, published: false, takenDownReason: 'Плутає речі' };

describe('AdminModelsPage', () => {
  const api = { models: vi.fn(), takeDown: vi.fn(), publish: vi.fn() };

  async function setup(models: TrainedModel[]) {
    Object.values(api).forEach((f) => f.mockReset());
    api.models.mockResolvedValue(models);
    TestBed.configureTestingModule({
      imports: [AdminModelsPage, translocoTesting()],
      providers: [provideRouter([]), { provide: TrainingApi, useValue: api }],
    });
    const fixture = TestBed.createComponent(AdminModelsPage);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();
    };
    await settle();
    const press = async (selector: string) => {
      el.querySelector<HTMLElement>(selector)!.click();
      await settle();
    };
    return { el, press };
  }

  it('shows released models only, not the ones an admin trains for themselves', async () => {
    const { el } = await setup([RELEASED, { ...MODEL, id: 'm2', name: 'Чернетка' }]);
    expect(el.querySelectorAll('li').length).toBe(1);
    expect(el.querySelector('li')!.textContent).toContain('Автор: Олена.');
    expect(el.querySelector('li a')!.getAttribute('href')).toBe('/models/m1');
  });

  it('takes a model down only with a reason', async () => {
    const { el, press } = await setup([RELEASED]);
    api.takeDown.mockResolvedValue(DOWN);
    await press('button.take-down');
    const field = el.querySelector('textarea')!;
    expect(document.activeElement).toBe(field);

    await press('.why button[type=submit]');
    expect(api.takeDown).not.toHaveBeenCalled();
    expect(el.querySelector('[role=alert]')!.textContent).toContain('Напишіть причину');

    field.value = ' Плутає речі ';
    field.dispatchEvent(new Event('input'));
    await press('.why button[type=submit]');
    expect(api.takeDown).toHaveBeenCalledWith('m1', 'Плутає речі');
    expect(el.querySelector('[role=status]')!.textContent).toContain('«Гривні» знято');
    expect(el.querySelector('.reason')!.textContent).toContain('Плутає речі');
  });

  it('changes nothing after "cancel"', async () => {
    const { el, press } = await setup([RELEASED]);
    await press('button.take-down');
    await press('.why button[type=button]');
    expect(el.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(el.querySelector('button.take-down'));
  });

  it('gives a model back', async () => {
    const { el, press } = await setup([DOWN]);
    api.publish.mockResolvedValue(RELEASED);
    await press('button.give-back');
    expect(api.publish).toHaveBeenCalledWith('m1');
    expect(el.querySelector('button.take-down')).not.toBeNull();
    expect(el.querySelector('[role="status"]')?.textContent).toContain('знову доступна всім');
  });

  it('does not say that people have a model which its author took back', async () => {
    const { el, press } = await setup([DOWN]);
    api.publish.mockResolvedValue({ ...DOWN, takenDownReason: null });
    await press('button.give-back');
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Заборону знято');
  });
});
