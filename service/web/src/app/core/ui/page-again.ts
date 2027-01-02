import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';

/** Opens the page that could not be loaded once more: it is made anew and asks for everything again. */
@Injectable({ providedIn: 'root' })
export class PageAgain {
  private readonly router = inject(Router);
  private opening = false;

  /** True while the same address means a new page (see `PagePerRecord`). */
  get isOpening(): boolean {
    return this.opening;
  }

  async open(): Promise<void> {
    if (this.opening) return;
    this.opening = true;
    try {
      await this.router.navigateByUrl(this.router.url, {
        onSameUrlNavigation: 'reload',
        replaceUrl: true,
      });
    } finally {
      this.opening = false;
    }
  }
}
