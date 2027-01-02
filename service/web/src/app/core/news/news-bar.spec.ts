import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { translocoTesting } from '../../../testing/i18n';
import { NarrationMode, Narrator } from '../narrator/narrator';
import { VoiceControlService } from '../voice/voice-control.service';
import { NEWS_PAUSE_MS, NewsBar } from './news-bar';
import { News, NewsItem } from './news.service';

@Component({ template: '' })
class Empty {}

const ANSWER: NewsItem = {
  id: 't1 1',
  key: 'news.answered',
  params: { subject: 'Пристрій мовчить' },
  path: '/support/t1',
};

describe('NewsBar', () => {
  const all = signal<readonly NewsItem[]>([]);
  const listed = signal<readonly string[] | null>(null);
  const mode = signal<NarrationMode>('off');
  const dictating = signal<unknown>(null);

  beforeEach(() => {
    sessionStorage.clear();
    all.set([]);
    listed.set(null);
    mode.set('off');
    dictating.set(null);
  });
  afterEach(() => document.querySelectorAll('.other').forEach((e) => e.remove()));

  async function setup(url = '/items') {
    TestBed.configureTestingModule({
      imports: [NewsBar, translocoTesting()],
      providers: [
        provideRouter([{ path: '**', component: Empty }]),
        { provide: News, useValue: { all, listed, shown: signal(null) } },
        { provide: Narrator, useValue: { mode } },
        { provide: VoiceControlService, useValue: { dictating } },
        { provide: NEWS_PAUSE_MS, useValue: 1 },
      ],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl(url);
    const fixture = TestBed.createComponent(NewsBar);
    const settle = async () => {
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r, 10));
      fixture.detectChanges();
    };
    const go = async (to: string) => {
      await router.navigateByUrl(to);
      await settle();
    };
    await settle();
    return { el: fixture.nativeElement as HTMLElement, go, settle };
  }

  it('tells what has come and leads there', async () => {
    const { el, settle } = await setup();
    // The live region is there before the news, or a screen reader would not notice it.
    expect(el.querySelector('[role=status]')!.textContent.trim()).toBe('');
    expect(el.querySelector('a')).toBeNull();

    all.set([ANSWER]);
    await settle();
    const said = el.querySelector('[role=status]')!.textContent.replace(/\s+/g, ' ').trim();
    expect(said).toMatch(/^Підтримка відповіла на звернення «Пристрій мовчить»\. /);
    // Who has an own screen reader stands at the heading and would go down the page, away from it.
    expect(said).toContain('перед заголовком сторінки');
    expect(el.querySelector('a')!.getAttribute('href')).toBe('/support/t1');
    expect(el.querySelector('[data-key]')).toBeNull();
  });

  it('names its key to those who listen to the site', async () => {
    mode.set('all');
    all.set([ANSWER]);
    const { el } = await setup();
    expect(el.querySelector('[role=status]')!.textContent).toContain('натисніть 0');
    expect(el.querySelector('[role=status]')!.textContent).not.toContain('перед заголовком');
    expect(el.querySelector('a')!.getAttribute('data-key')).toBe('0');
  });

  it('tells the same news once and goes away with the page', async () => {
    all.set([ANSWER]);
    const { el, go } = await setup();
    expect(el.querySelector('a')).not.toBeNull();
    await go('/device');
    expect(el.querySelector('a')).toBeNull();
    await go('/items');
    expect(el.querySelector('a')).toBeNull();
  });

  it('can be put off', async () => {
    all.set([ANSWER]);
    const { el, settle } = await setup();
    el.querySelector('button')!.click();
    await settle();
    expect(el.querySelector('a')).toBeNull();
  });

  it('waits while the person writes, dictates or answers a question', async () => {
    const field = document.createElement('input');
    field.className = 'other';
    document.body.append(field);
    field.focus();
    all.set([ANSWER]);
    const { el, go } = await setup();
    expect(el.querySelector('a')).toBeNull();

    field.blur();
    dictating.set({});
    await go('/device');
    expect(el.querySelector('a')).toBeNull();

    dictating.set(null);
    await go('/items');
    expect(el.querySelector('a')).not.toBeNull();
  });

  it('leaves its list to the home page and tells there only what comes later', async () => {
    all.set([ANSWER]);
    const { el, settle } = await setup('/');
    expect(el.querySelector('a')).toBeNull();
    listed.set([ANSWER.id]);
    await settle();
    expect(el.querySelector('a')).toBeNull();
    all.set([ANSWER, { ...ANSWER, id: 't2 1', path: '/support/t2' }]);
    await settle();
    expect(el.querySelector('a')!.getAttribute('href')).toBe('/support/t2');
  });

  it('tells what the home page could not wait for', async () => {
    const { el, settle } = await setup('/');
    listed.set([]);
    all.set([ANSWER]);
    await settle();
    expect(el.querySelector('a')!.getAttribute('href')).toBe('/support/t1');
  });

  it('is silent where the news is open already', async () => {
    all.set([ANSWER]);
    const { el } = await setup('/support/t1');
    expect(el.querySelector('a')).toBeNull();
  });
});
