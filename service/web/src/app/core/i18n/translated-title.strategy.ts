import { Injectable, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TranslocoService } from '@jsverse/transloco';

/**
 * Route `title` holds an i18n key. On every navigation the tab title is updated and the
 * page name is announced, because screen readers do not notice SPA navigation by themselves.
 * Going to another part of the same page is not a new page.
 */
@Injectable()
export class TranslatedTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly i18n = inject(TranslocoService);
  private readonly announcer = inject(LiveAnnouncer);
  private path: string | null = null;

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const key = this.buildTitle(snapshot);
    if (!key) {
      return;
    }
    const page = this.i18n.translate(key);
    this.title.setTitle(`${page} — ${this.i18n.translate('app.name')}`);
    const [path] = snapshot.url.split(/[?#]/);
    if (path !== this.path) {
      void this.announcer.announce(page);
    }
    this.path = path;
  }
}
