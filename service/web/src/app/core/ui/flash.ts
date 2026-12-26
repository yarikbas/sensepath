import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component, DestroyRef, Injectable, effect, inject, signal } from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { Narrator } from '../narrator/narrator';

export interface FlashMessage {
  key: string;
  params?: Record<string, unknown>;
}

/** What came of an action that ends on another page: that page shows and says it once. */
@Injectable({ providedIn: 'root' })
export class Flash {
  private readonly message = signal<FlashMessage | null>(null);
  readonly now = this.message.asReadonly();

  show(key: string, params?: Record<string, unknown>): void {
    this.message.set({ key, params });
  }

  clear(): void {
    this.message.set(null);
  }
}

/** The place for the message on a page; it goes away with the page. */
@Component({
  selector: 'app-flash',
  imports: [TranslocoPipe],
  template: `
    @if (flash.now(); as m) {
      <p role="status" class="flash">{{ m.key | transloco: m.params }}</p>
    }
  `,
})
export class FlashPlace {
  protected readonly flash = inject(Flash);

  constructor() {
    const narrator = inject(Narrator);
    const announcer = inject(LiveAnnouncer);
    const i18n = inject(TranslocoService);
    inject(DestroyRef).onDestroy(() => this.flash.clear());
    effect(() => {
      const message = this.flash.now();
      // Screen readers say only what changes on a page, and this is there from the beginning.
      if (message && !narrator.on()) {
        void announcer.announce(i18n.translate(message.key, message.params));
      }
    });
  }
}
