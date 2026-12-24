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

  it('moves focus to the main content on an in-app navigation for an own-reader user', async () => {
    TestBed.inject(Narrator).chooseReader(true);
    TestBed.inject(NavigationFocus);
    TestBed.tick();

    await go('/other'); // first navigation only establishes where we are
    focusAway();
    await go('/'); // a later navigation moves the focus to the new page

    expect(document.activeElement).toBe(main);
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
