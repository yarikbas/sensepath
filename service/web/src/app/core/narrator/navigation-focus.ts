import { DOCUMENT, Injectable, effect, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription, filter } from 'rxjs';
import { Narrator } from './narrator';

/**
 * Moves the focus to the page's content on an in-app navigation for a person who reads the site with
 * their own screen reader. The site stays silent for them, but without this the reader is left on the
 * link that was activated and never reaches the new page. When the site reads itself aloud the
 * {@link PageNarrator} does the same move, so this stays out of the way then.
 */
@Injectable({ providedIn: 'root' })
export class NavigationFocus {
  private readonly narrator = inject(Narrator);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);

  private navigation: Subscription | null = null;

  constructor() {
    effect(() => {
      if (this.narrator.ownReader()) {
        this.follow();
      } else {
        this.stop();
      }
    });
  }

  private follow(): void {
    if (this.navigation) {
      return;
    }
    // The first page opens as usual (the menu is read first); only a later navigation moves the focus.
    let path = this.router.navigated ? this.path() : null;
    this.navigation = this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe(() => {
        if (path !== null && this.path() !== path) {
          this.document.getElementById('main-content')?.focus();
        }
        path = this.path();
      });
  }

  private stop(): void {
    this.navigation?.unsubscribe();
    this.navigation = null;
  }

  private path(): string {
    return this.router.url.split(/[?#]/)[0];
  }
}
