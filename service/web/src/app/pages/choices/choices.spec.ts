import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { fakeAuth } from '../../../testing/auth';
import { translocoTesting } from '../../../testing/i18n';
import { AuthService } from '../../core/auth/auth.service';
import { Choices } from './choices';

describe('Choices', () => {
  const logout = vi.fn(async () => undefined);

  async function setup(page: string) {
    await TestBed.configureTestingModule({
      imports: [Choices, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { ...fakeAuth('user'), logout } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(Choices);
    fixture.componentRef.setInput('page', page);
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('lists a few links, each with a sentence about it', async () => {
    const { el } = await setup('home');
    const links = [...el.querySelectorAll('a')];
    expect(links.map((a) => a.textContent!.trim())).toEqual([
      'Мої конфігурації',
      'Мої предмети',
      'Мій пристрій',
      'Підтримка',
      'Профіль',
    ]);
    expect(links[1].getAttribute('href')).toBe('/items');
    expect(el.querySelectorAll('li')[1].textContent).toContain('Речі, які ви додали самі');
    expect(el.querySelectorAll('li app-icon')).toHaveLength(5);
  });

  it('signs out from the profile and opens the home page', async () => {
    const { fixture, el } = await setup('profile');
    const open = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const button = el.querySelector<HTMLButtonElement>('button.logout')!;
    expect(button.textContent!.trim()).toBe('Вийти з акаунта');
    button.click();
    await fixture.whenStable();
    expect(logout).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('/');
  });
});
