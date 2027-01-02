import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { HOME_WAIT_MS, HomePage } from './home.page';
import { Role } from '../../core/auth/auth.models';
import { AuthService } from '../../core/auth/auth.service';
import { Advice, NextStep } from '../../core/next-step/next-step';
import { News, NewsItem } from '../../core/news/news.service';
import { fakeAuth } from '../../../testing/auth';
import uk from '../../../../public/i18n/uk.json';
import { translocoTesting } from '../../../testing/i18n';

describe('HomePage', () => {
  const DONE: Advice = { step: 'done', page: 'settings', path: '/settings' };
  const nextStep = { find: vi.fn() };
  const known = signal(true);
  const listed = signal<readonly string[] | null>(null);

  beforeEach(() => {
    known.set(true);
    listed.set(null);
  });

  async function setup(
    all: NewsItem[] = [],
    {
      query = {},
      step = DONE,
      role = 'user',
      wait = 1000,
    }: { query?: Record<string, string>; step?: Advice; role?: Role | null; wait?: number } = {},
  ) {
    nextStep.find.mockReset().mockResolvedValue(step);
    await TestBed.configureTestingModule({
      imports: [HomePage, translocoTesting()],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { queryParamMap: of(convertToParamMap(query)) },
        },
        { provide: AuthService, useValue: fakeAuth(role ?? undefined) },
        { provide: NextStep, useValue: nextStep },
        {
          provide: News,
          useValue: {
            all: signal(all),
            shown: signal(all.find((n) => n.id === 'told') ?? null),
            known,
            listed,
          },
        },
        { provide: HOME_WAIT_MS, useValue: wait },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(HomePage);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('asks a guest about the account and nothing else', async () => {
    const el = await setup([], { role: null });
    expect(el.querySelector('h1')!.textContent).toBe('Чи є у вас акаунт?');
    expect([...el.querySelectorAll('a, button')].map((a) => a.textContent!.trim())).toEqual([
      'Так, увійти',
      'Ні, зареєструватися',
    ]);
    expect([...el.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '/login',
      '/register',
    ]);
  });

  it('is read only when the news and the next step are in their places', async () => {
    known.set(false);
    const item = { id: 'c1', key: 'news.learned', params: { name: 'Дім' }, path: '/c/1' };
    const el = await setup([item]);
    expect(el.querySelector('[data-loading]')).not.toBeNull();
    expect(listed()).toBeNull();
    known.set(true);
    await TestBed.inject(ApplicationRef).whenStable();
    expect(el.querySelector('[data-loading]')).toBeNull();
    expect(listed()).toEqual(['c1']);
  });

  it('does not wait long for a slow server', async () => {
    known.set(false);
    const el = await setup([], { wait: 1 });
    await new Promise((r) => setTimeout(r, 10));
    await TestBed.inject(ApplicationRef).whenStable();
    expect(el.querySelector('[data-loading]')).toBeNull();
    expect(listed()).toEqual([]);
  });

  it('shows the name of the person, but does not say it', async () => {
    const el = await setup();
    expect(el.querySelector('h1 [data-unsaid]')!.textContent).toBe(', Олена');
  });

  it('lists what waits for the person, without what is told above the page', async () => {
    const item = (id: string, name: string): NewsItem => ({
      id,
      key: 'news.learned',
      params: { name },
      path: `/configurations/${id}`,
    });
    const el = await setup([item('told', 'Дача'), item('c1', 'Дім')]);
    const links = [...el.querySelectorAll('.news a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/configurations/c1']);
    expect(links[0].textContent).toContain('Дім');
  });

  it('shows no empty list when nothing waits', async () => {
    const el = await setup();
    expect(el.textContent).toContain('Вітаємо, Олена');
    expect(el.querySelector('.news')).toBeNull();
    expect(el.querySelector('[role="alert"]')).toBeNull();
  });

  it('names the mode in which the page that did not open works', async () => {
    const el = await setup([], { query: { closed: 'training' } });
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('в іншому режимі');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Помічник');
    expect(el.querySelector('a.mode')?.getAttribute('href')).toBe('/settings/mode');
  });

  it('does not promise a mode the person cannot switch to', async () => {
    const el = await setup([], { query: { closed: 'labeling' } });
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('адміністратор дав');
  });

  it('offers the parts of the site with a sentence about each', async () => {
    const el = await setup();
    const links = [...el.querySelectorAll('app-choices a')];
    expect(links.map((a) => a.textContent!.trim())).toEqual([
      'Мої конфігурації',
      'Мої предмети',
      'Мій пристрій',
      'Підтримка',
      'Профіль',
    ]);
    expect(el.querySelector('a.mode')).toBeNull();
  });

  it('names the next step with one link', async () => {
    const el = await setup([], {
      step: {
        step: 'photos',
        name: 'Мої ключі',
        count: 2,
        page: 'item',
        path: '/items/d1',
      },
    });
    const link = el.querySelector('.next-step a')!;
    expect(link.textContent?.trim()).toBe('Додати фото до «Мої ключі», ще щонайменше: 2');
    expect(link.getAttribute('href')).toBe('/items/d1');
  });

  it('leads a new person on, after the list that begins with configurations', async () => {
    const el = await setup([], {
      step: { step: 'configuration', page: 'configurationNew', path: '/configurations/new' },
    });
    expect(el.querySelector('a')?.getAttribute('href')).toBe('/configurations');
    const step = el.querySelector('[data-guide] a')!;
    expect(step.getAttribute('href')).toBe('/configurations/new');
    expect(step.textContent?.trim()).toBe('Створити конфігурацію');
  });

  it('shows no step when nothing has to be done', async () => {
    const el = await setup();
    expect(el.querySelector('.next-step')).toBeNull();
  });

  it('has a button for every step it shows', () => {
    const silent = ['guest', 'done', 'unknown', 'returned'];
    silent.push('helped', 'annotate', 'answer', 'quiet');
    const shown = Object.keys(uk.assistant.next).filter((step) => !silent.includes(step));
    expect(Object.keys(uk.nextStep).sort()).toEqual([...shown, 'title'].sort());
  });

  it('offers a new item as the next step when there is nothing left to do', async () => {
    const el = await setup();
    const last = [...el.querySelectorAll<HTMLAnchorElement>('a')].at(-1)!;
    expect([last.textContent!.trim(), last.getAttribute('href')]).toEqual([
      'Додати свій предмет',
      '/items/new',
    ]);
    expect(last.matches('[data-guide]')).toBe(true);
  });

  it('puts the next step after everything else, so that nothing moves when it is known', async () => {
    const step: Advice = { step: 'device', page: 'device', path: '/device?part=connect' };
    const news = {
      id: 'c1',
      key: 'news.learned',
      params: { name: 'Дім' },
      path: '/configurations/c1',
    };
    const el = await setup([news], { step });
    const links = [...el.querySelectorAll('a')];
    expect(links[0].getAttribute('href')).toBe('/configurations');
    expect(links.at(-1)!.textContent!.trim()).toBe('Під’єднати пристрій');
    expect(links.at(-1)!.closest('[data-guide]')).not.toBeNull();
  });
});
