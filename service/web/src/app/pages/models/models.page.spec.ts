import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ModelsPage } from './models.page';
import { TrainingApi } from '../../core/training/training-api';
import { TrainedModel } from '../../core/training/training.models';
import { MODEL } from '../../../testing/training';
import { translocoTesting } from '../../../testing/i18n';

describe('ModelsPage', () => {
  async function setup(models: TrainedModel[]) {
    await TestBed.configureTestingModule({
      imports: [ModelsPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: TrainingApi, useValue: { models: async () => models } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ModelsPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { el: fixture.nativeElement as HTMLElement };
  }

  it('lists models with their purpose, numbers and state, and links to the details', async () => {
    const { el } = await setup([MODEL]);

    const item = el.querySelector('li')!;
    expect(item.querySelector('a')!.textContent).toContain('Гривні, версія 3');
    expect(item.querySelector('a')!.getAttribute('href')).toBe('/models/m1');
    expect(item.textContent).toContain('Для магазину');
    expect(item.textContent).toMatch(/називає правильно\s*90%\s*Досить/);
    expect(item.textContent).toMatch(/знаходить\s*75%\s*Досить/);
    expect(item.querySelector('.badge')!.textContent).toContain('Можна випустити');
  });

  it('says who made a model of somebody else', async () => {
    const { el } = await setup([
      {
        ...MODEL,
        mine: false,
        published: true,
        author: 'Олена',
        sharedAt: '2026-12-22T12:00:00Z',
      },
    ]);

    expect(el.querySelector('li')!.textContent).toContain('Олена');
    expect(el.querySelector('li')!.textContent).toContain('Випущено');
  });

  it.each([
    [{ goodEnough: false }, 'Ще слабка'],
    [{ takenDownReason: 'Плутає речі' }, 'Знято'],
  ])('says in two words what can be done with it (%o)', async (state, words) => {
    const { el } = await setup([{ ...MODEL, ...state }]);
    expect(el.querySelector('.badge')!.textContent).toContain(words);
  });

  it('says when there are no models yet', async () => {
    const { el } = await setup([]);

    expect(el.textContent).toContain('Моделей ще немає');
  });
});
