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
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('lists models with their purpose, numbers and state, and links to the details', async () => {
    const { el } = await setup([MODEL]);

    const item = el.querySelector('li')!;
    expect(item.querySelector('a')!.textContent).toContain('Гривні, версія 3');
    expect(item.querySelector('a')!.getAttribute('href')).toBe('/models/m1');
    expect(item.textContent).toContain('Для магазину.');
    expect(item.textContent).toContain('F1: 82%, точність: 90%, повнота: 75%.');
    expect(item.textContent).toContain('Не опубліковано');
    expect(item.textContent).toContain('лише для вас');
  });

  it('says who made a model of somebody else', async () => {
    const { el } = await setup([
      { ...MODEL, mine: false, author: 'Олена', sharedAt: '2026-12-22T12:00:00Z' },
    ]);

    expect(el.querySelector('li')!.textContent).toContain('Автор: Олена.');
    expect(el.querySelector('li')!.textContent).toContain('доступна всім');
  });

  it('gives five at a time', async () => {
    const { fixture, el } = await setup([1, 2, 3, 4, 5, 6].map((n) => ({ ...MODEL, id: `m${n}` })));
    expect(el.querySelectorAll('li').length).toBe(5);

    el.querySelector<HTMLButtonElement>('button.more')!.click();
    await fixture.whenStable();

    expect(el.querySelectorAll('li').length).toBe(6);
    expect(el.querySelector('button.more')).toBeNull();
  });

  it('says when there are no models yet', async () => {
    const { el } = await setup([]);

    expect(el.textContent).toContain('Моделей ще немає');
  });
});
