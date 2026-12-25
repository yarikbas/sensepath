import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DOCUMENT, Injectable, Injector, afterNextRender, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { Narrator } from './narrator';

/**
 * Moves the focus to the heading of a page opened inside the site. A screen reader otherwise stays
 * where the link was, often after the end of the new page, and nobody has told the site that one is
 * running. When the site reads itself aloud, PageNarrator moves the focus.
 */
@Injectable({ providedIn: 'root' })
export class NavigationFocus {
  private readonly narrator = inject(Narrator);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly announcer = inject(LiveAnnouncer);
  private readonly injector = inject(Injector);

  constructor() {
    // The first page opens as usual: a screen reader reads it from the top by itself.
    let path = this.router.navigated ? this.path() : null;
    this.router.events
      .pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        if (path !== null && this.path() !== path && !this.narrator.on()) {
          this.toHeading();
        }
        path = this.path();
      });
  }

  /** After the page has been drawn. */
  toHeading(): void {
    afterNextRender(
      () => {
        const main = this.document.getElementById('main-content');
        const heading = main?.querySelector<HTMLElement>('h1');
        if (heading) {
          heading.tabIndex = -1;
          // The heading is read when it gets the focus; the announcement would say the same again.
          this.announcer.clear();
        }
        (heading ?? main)?.focus();
      },
      { injector: this.injector },
    );
  }

  private path(): string {
    return this.router.url.split(/[?#]/)[0];
  }
}
