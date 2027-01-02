import { Injectable, Injector, inject } from '@angular/core';
import { ActivatedRouteSnapshot, BaseRouteReuseStrategy } from '@angular/router';
import { ConfigurationDraft } from '../configurations/draft';
import { DRAFT } from '../configurations/address';
import { PageAgain } from '../ui/page-again';

/**
 * Another record is another page. The router would keep the page and only change its id, and the page
 * would go on showing the ticket, the thing or the training it has loaded in the beginning.
 */
@Injectable()
export class PagePerRecord extends BaseRouteReuseStrategy {
  private readonly injector = inject(Injector);

  override shouldReuseRoute(
    future: ActivatedRouteSnapshot,
    current: ActivatedRouteSnapshot,
  ): boolean {
    if (!super.shouldReuseRoute(future, current)) {
      return false;
    }
    // The page that could not be loaded is opened once more; what is around it stays.
    if (
      !future.firstChild &&
      // The route of a page loaded on demand names no component, its snapshot does.
      future.component &&
      this.injector.get(PageAgain).isOpening
    ) {
      return false;
    }
    const [to, from] = [future.params, current.params];
    return (
      Object.keys(to).every((name) => to[name] === from[name]) ||
      // A new configuration gets its address when it is saved; the page is the same.
      (from['id'] === DRAFT && this.injector.get(ConfigurationDraft).now()?.id === to['id'])
    );
  }
}
