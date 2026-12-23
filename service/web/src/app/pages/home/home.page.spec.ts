import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { HomePage } from './home.page';
import { AuthService } from '../../core/auth/auth.service';
import { News } from '../../core/news/news.service';
import { SUMMARY } from '../../../testing/support';
import { translocoTesting } from '../../../testing/i18n';

describe('HomePage', () => {
  async function setup(
    answers: unknown[],
    returned: unknown[],
    query: Record<string, string> = {},
  ) {
    await TestBed.configureTestingModule({
      imports: [HomePage, translocoTesting()],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: of(convertToParamMap(query)) },
        },
        { provide: AuthService, useValue: { user: signal({ displayName: 'Олена' }) } },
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
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('explains why another page did not open', async () => {
    const el = await setup([], [], { closed: 'true' });
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('в іншому режимі');
    expect(el.querySelector('a.mode')?.getAttribute('href')).toBe('/settings/mode');
  });
});
