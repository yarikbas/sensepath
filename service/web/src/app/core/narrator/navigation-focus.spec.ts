import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { translocoTesting } from '../../../testing/i18n';
import { Narrator } from './narrator';
import { NavigationFocus } from './navigation-focus';

@Component({ template: '' })
class EmptyPage {}

describe('NavigationFocus', () => {
  let main: HTMLElement;

  const settled = () => new Promise((r) => setTimeout(r, 10));

  async function go(url: string): Promise<void> {
    await TestBed.inject(Router).navigateByUrl(url);
    await settled();
  }

  /** The person activated a link in the menu; the focus is there when the page changes. */
  function focusAway(): void {
    document.getElementById('link')!.focus();
  }

  beforeEach(() => {
    localStorage.clear();
    // A persistent main region, like the app shell's <main id="main-content">.
    document.body.insertAdjacentHTML(
      'beforeend',
      '<a id="link" href="/x">menu</a><main id="main-content" tabindex="-1"></main>',
    );
    main = document.getElementById('main-content')!;
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        provideRouter([
          { path: '', component: EmptyPage },
          { path: 'other', component: EmptyPage },
        ]),
      ],
    });
  });

  afterEach(() => {
    document.getElementById('link')?.remove();
    main.remove();
  });

  /** Opens a page with this content in place of the first one. */
  async function openWith(html: string): Promise<void> {
    TestBed.inject(Narrator).chooseReader(true);
    TestBed.inject(NavigationFocus);
    TestBed.tick();
    await go('/other'); // the first navigation only establishes where we are
    focusAway();
    main.innerHTML = html;
    await go('/');
    await new Promise((r) => setTimeout(r, 200));
  }

  it('moves the focus of an own-reader user to the name of the new page', async () => {
    await openWith('<h1>Профіль</h1><button>Вийти</button>');
    expect(document.activeElement).toBe(main.querySelector('h1'));
  });

  it('moves it to the page itself when the page has no name', async () => {
    await openWith('');
    expect(document.activeElement).toBe(main);
  });

  it('moves it to the field when the page asks one question', async () => {
    await openWith(
      '<h1>Вхід</h1><app-parts class="open"><p class="step">Крок 1 із 2</p><input></app-parts>',
    );
    expect(document.activeElement).toBe(main.querySelector('input'));
  });

  it('leaves the focus alone when nobody reads the site', async () => {
    TestBed.inject(NavigationFocus);
    TestBed.tick();

    await go('/other');
    focusAway();
    await go('/');

    expect(document.activeElement).not.toBe(main);
  });

  it('leaves the focus to the narrator when the site reads aloud', async () => {
    // The site itself reads (not an own reader): PageNarrator moves the focus, not this service.
    TestBed.inject(Narrator).set(true);
    TestBed.inject(NavigationFocus);
    TestBed.tick();

    await go('/other');
    focusAway();
    await go('/');

    expect(document.activeElement).not.toBe(main);
  });
});
