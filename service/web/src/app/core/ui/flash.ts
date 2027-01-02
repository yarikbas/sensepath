import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component, Injectable, computed, effect, inject, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { filter } from 'rxjs';
import { Narrator } from '../narrator/narrator';

export interface FlashMessage {
  key: string;
  params?: Record<string, unknown>;
}

interface Shown extends FlashMessage {
  /** Grows with every message, so that a page tells the ones before it from the ones after. */
  turn: number;
  /** The action stays on its page; otherwise the message waits for the next one. */
  here: boolean;
  /** The page it belongs to, and whether the person has got there. */
  page: string;
  arrived: boolean;
}

/** What came of an action: the page where the person is after it shows and says it once. */
@Injectable({ providedIn: 'root' })
export class Flash {
  private readonly router = inject(Router);
  private readonly message = signal<Shown | null>(null);
  private shown = 0;
  readonly now = this.message.asReadonly();

  constructor() {
    this.router.events
      .pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe(() => this.arrive());
  }

  /** How many messages there have been. */
  get turns(): number {
    return this.shown;
  }

  show(key: string, params?: Record<string, unknown>, { here = false } = {}): void {
    const turn = ++this.shown;
    this.message.set({ key, params, turn, here, page: this.page(), arrived: here });
  }

  clear(): void {
    this.message.set(null);
  }

  private arrive(): void {
    const message = this.message();
    const page = this.page();
    if (!message || page === message.page) return;
    if (message.arrived) {
      this.message.set(null);
    } else {
      this.message.set({ ...message, page, arrived: true });
    }
  }

  private page(): string {
    return this.router.url.split(/[?#]/)[0];
  }
}

/** The place for the message on a page. */
@Component({
  selector: 'app-flash',
  imports: [TranslocoPipe],
  template: `
    @if (message(); as m) {
      <p role="status" class="flash">{{ m.key | transloco: m.params }}</p>
    }
  `,
})
export class FlashPlace {
  private readonly flash = inject(Flash);
  private readonly before = this.flash.turns;
  /** A page that is being left does not show what is meant for the next one. */
  protected readonly message = computed(
    () => {
      const message = this.flash.now();
      const meant = message && (message.here || message.arrived || message.turn <= this.before);
      return meant ? message : null;
    },
    // The same message is not said anew when the person gets to its page.
    { equal: (a, b) => a?.turn === b?.turn },
  );

  constructor() {
    const narrator = inject(Narrator);
    const announcer = inject(LiveAnnouncer);
    const i18n = inject(TranslocoService);
    effect(() => {
      const message = this.message();
      // Screen readers say only what changes on a page, and this is there from the beginning.
      if (message && !narrator.on()) {
        void announcer.announce(i18n.translate(message.key, message.params));
      }
    });
  }
}
