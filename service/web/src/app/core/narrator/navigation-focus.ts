import { DOCUMENT, Injectable, effect, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription, filter } from 'rxjs';
import { Screen, isTextField } from '../screens/screen';
import { screenOf } from '../site-map/site-map';
import { Narrator } from './narrator';

/**
 * Moves the focus to the new screen on an in-app navigation for a person who reads the site with
 * their own screen reader. The site stays silent for them, but without this the reader is left on the
 * link that was activated and never reaches the new page. The focus goes to the name of the screen
 * or, when it asks a question of a form, to its field. When the site reads itself aloud the
 * {@link PageNarrator} does the same move, so this stays out of the way then.
 */
@Injectable({ providedIn: 'root' })
export class NavigationFocus {
  private readonly narrator = inject(Narrator);
  private readonly router = inject(Router);
  private readonly screen = inject(Screen);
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
        const now = this.path();
        if (path !== null && now !== path) {
          void this.screen.settled().then(() => {
            if (this.navigation && this.path() === now) {
              this.focusScreen();
            }
          });
        }
        path = now;
      });
  }

  private stop(): void {
    this.navigation?.unsubscribe();
    this.navigation = null;
  }

  private focusScreen(): void {
    const main = this.document.getElementById('main-content');
    if (this.document.activeElement?.closest('#main-content *')) {
      // The page has already put the focus where it is needed.
      return;
    }
    const start = this.screen.beginning();
    const isQuestion = main?.querySelector('app-parts .step') != null;
    const heading = this.screen.heading();
    if (isQuestion && start && isTextField(start)) {
      start.focus();
    } else if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    } else {
      main?.focus();
    }
  }

  private path(): string {
    return screenOf(this.router.url);
  }
}
