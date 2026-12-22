import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HomePage } from './home.page';
import { AuthService } from '../../core/auth/auth.service';
import { News } from '../../core/news/news.service';
import { SUMMARY } from '../../../testing/support';
import { translocoTesting } from '../../../testing/i18n';

describe('HomePage', () => {
  async function setup(answers: unknown[], returned: unknown[]) {
    await TestBed.configureTestingModule({
      imports: [HomePage, translocoTesting()],
      providers: [
        provideRouter([]),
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
  });
});
