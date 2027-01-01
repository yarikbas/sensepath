import { DOCUMENT, Injectable, inject, signal } from '@angular/core';
import { NavigationError, NavigationStart, Router } from '@angular/router';
import { filter } from 'rxjs';

const KEY = 'sensepath.lostPage';
/** A page that is lost again so soon is not helped by loading the site once more. */
const AGAIN_MS = 60_000;

/**
 * The code of a page comes when the page is first opened. Without the internet it does not come, and after an
 * update of the site its old file is gone: the link would then do nothing, in silence.
 */
@Injectable({ providedIn: 'root' })
export class LostPage {
  private readonly document = inject(DOCUMENT);
  private readonly window = this.document.defaultView!;
  private readonly router = inject(Router);
  /** Where the person was going and has not got. */
  private readonly lost = signal<string | null>(null);
  readonly url = this.lost.asReadonly();

  constructor() {
    this.router.events.pipe(filter((e) => e instanceof NavigationStart)).subscribe(() => {
      this.lost.set(null);
    });
    this.window.addEventListener('online', () => this.again());
  }

  onError({ url }: NavigationError): void {
    if (this.window.navigator.onLine && !this.wasJustLoaded(url)) {
      this.load(url);
    } else {
      this.lost.set(url);
    }
  }

  /** Opens it once more, when the person asks or when the internet is back. */
  again(): void {
    const url = this.lost();
    if (url) void this.router.navigateByUrl(url);
  }

  /** The whole site anew, with the names of its present files. */
  protected load(url: string): void {
    this.document.location.assign(url);
  }

  private wasJustLoaded(url: string): boolean {
    try {
      const [before, at] = (sessionStorage.getItem(KEY) ?? '').split('\n');
      sessionStorage.setItem(KEY, `${url}\n${Date.now()}`);
      return before === url && Date.now() - Number(at) < AGAIN_MS;
    } catch {
      return true; // without storage the site might load itself for ever
    }
  }
}
