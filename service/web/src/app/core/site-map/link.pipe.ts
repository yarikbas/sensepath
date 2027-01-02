import { Pipe, PipeTransform, inject } from '@angular/core';
import { Router, UrlTree } from '@angular/router';

/** For `routerLink` with an address that names the part of the page: `/devices?part=pair`. */
@Pipe({ name: 'link' })
export class LinkPipe implements PipeTransform {
  private readonly router = inject(Router);

  transform(path: string | null): UrlTree {
    return this.router.parseUrl(path ?? '/');
  }
}
