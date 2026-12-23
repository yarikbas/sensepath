import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HomePage } from './home.page';
import { AuthService } from '../../core/auth/auth.service';
import { Advice, NextStep } from '../../core/next-step/next-step';
import { News } from '../../core/news/news.service';
import { SUMMARY } from '../../../testing/support';
import uk from '../../../../public/i18n/uk.json';
import { translocoTesting } from '../../../testing/i18n';

describe('HomePage', () => {
  const DONE: Advice = { step: 'done', page: 'settings', path: '/settings' };
  const nextStep = { find: vi.fn() };

  async function setup(answers: unknown[], returned: unknown[], step: Advice = DONE) {
    nextStep.find.mockReset().mockResolvedValue(step);
    await TestBed.configureTestingModule({
      imports: [HomePage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { user: signal({ displayName: 'Олена' }) } },
        { provide: NextStep, useValue: nextStep },
        { provide: News, useValue: { answers: signal(answers), returned: signal(returned) } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(HomePage);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('leads to an answer from support and to a returned dataset', async () => {
    const el = await setup([SUMMARY], [{ id: 'd1', name: 'Кухня' }]);
    const links = [...el.querySelectorAll('.news a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/support/t1', '/datasets/d1']);
    expect(links[0].textContent).toContain('Пристрій мовчить');
    expect(links[1].textContent).toContain('Кухня');
  });

  it('shows no empty list when nothing waits', async () => {
    const el = await setup([], []);
    expect(el.textContent).toContain('Вітаємо, Олена');
    expect(el.querySelector('.news')).toBeNull();
  });

  it('names the next step with one link', async () => {
    const el = await setup([], [], {
      step: 'photos',
      name: 'Мої ключі',
      count: 2,
      page: 'dataset',
      path: '/datasets/d1',
    });
    const link = el.querySelector('.next-step a')!;
    expect(link.textContent?.trim()).toBe('Додати фото до «Мої ключі», ще щонайменше: 2');
    expect(link.getAttribute('href')).toBe('/datasets/d1');
  });

  it('shows no step when nothing has to be done', async () => {
    const el = await setup([], []);
    expect(el.querySelector('.next-step')).toBeNull();
  });

  it('has a button for every step it shows', () => {
    const silent = ['guest', 'done', 'unknown', 'returned'];
    const shown = Object.keys(uk.assistant.next).filter((step) => !silent.includes(step));
    expect(Object.keys(uk.nextStep).sort()).toEqual([...shown, 'title'].sort());
  });
});
