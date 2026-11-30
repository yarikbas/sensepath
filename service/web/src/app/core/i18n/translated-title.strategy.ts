import { Injectable, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TranslocoService } from '@jsverse/transloco';

/**
 * Route `title` holds an i18n key. On every navigation the tab title is updated and the
 * page name is announced, because screen readers do not notice SPA navigation by themselves.
 */
@Injectable()
export class TranslatedTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly i18n = inject(TranslocoService);
  private readonly announcer = inject(LiveAnnouncer);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const key = this.buildTitle(snapshot);
    if (!key) {
      return;
    }
    const page = this.i18n.translate(key);
    this.title.setTitle(`${page} — ${this.i18n.translate('app.name')}`);
    void this.announcer.announce(page);
  }
}
