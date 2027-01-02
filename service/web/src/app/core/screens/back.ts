import { DOCUMENT, Injectable, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { OpenPage, PAGES, PART, PageId, parentOf } from '../site-map/site-map';

/** What the open page has inside: `earlier` is the part before the open one, null for their list. */
export interface Inside {
  /** Undefined when there is nothing to go back to inside the page. */
  earlier(): string | null | undefined;
}

const WINDOWS = '[role=dialog], [role=alertdialog]';

export interface Way {
  /** Translation key of the page it leads to, or null inside the same page. */
  title: string | null;
  path: string;
  part: string | null;
}

/** One step back: to the earlier question or the list of parts, then to the page above, then home. */
@Injectable({ providedIn: 'root' })
export class Back {
  private readonly page = inject(OpenPage);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);

  private readonly inside = signal<Inside | null>(null);
  /** The part of each page the person was in last: a thing is opened from there. */
  private readonly left = new Map<string, string>();
  private readonly path = signal('/');
  /** The configuration a new thing is made for: the way up leads back to it. */
  private readonly madeFor = signal<string | null>(null);

  readonly way = computed<Way | null>(() => {
    const id = this.page.id();
    const earlier = this.inside()?.earlier();
    if (earlier !== undefined) {
      return { title: null, path: this.path(), part: earlier };
    }
    if (id === 'home') {
      return null;
    }
    const made = this.madeFor();
    if (made && (id === 'itemNew' || id === 'item')) {
      return { title: 'pages.configuration', path: `/configurations/${made}`, part: null };
    }
    const parent: PageId = parentOf(this.auth, id) ?? 'home';
    const { path } = PAGES[parent];
    return { title: `pages.${parent}`, path, part: this.left.get(path) ?? null };
  });

  constructor() {
    this.router.events.pipe(filter((e) => e instanceof NavigationEnd)).subscribe(() => {
      const path = this.router.url.split(/[?#]/)[0];
      const part = this.page.part();
      if (part) {
        this.left.set(path, part);
      } else {
        this.left.delete(path);
      }
      this.path.set(path);
      this.madeFor.set(this.router.parseUrl(this.router.url).queryParams['for'] ?? null);
    });
  }

  /** The page tells what it has inside while it is open. */
  opened(inside: Inside): () => void {
    this.inside.set(inside);
    return () => this.inside.update((now) => (now === inside ? null : now));
  }

  /** A window over the page is what the person goes back from; true when there was one. */
  closeWindow(): boolean {
    const windows = this.document.querySelectorAll(WINDOWS);
    const last = windows[windows.length - 1];
    // Every window closes with Escape and knows itself what that means.
    last?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, cancelable: true }),
    );
    return last !== undefined;
  }

  go(): void {
    if (this.closeWindow()) {
      return;
    }
    const way = this.way();
    if (way) {
      // A step inside the page keeps the rest of its address: what was typed and what it is for.
      void this.router.navigate([way.path], {
        queryParams: { [PART]: way.part },
        queryParamsHandling: way.title === null ? 'merge' : null,
      });
    }
  }
}
