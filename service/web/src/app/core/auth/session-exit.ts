import { Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { AuthService } from './auth.service';

/**
 * When a signed-in person's session ends on its own (see {@link AuthService.sessionEnded}), takes them
 * to the login page with a note so they know why. The route guards only redirect on a navigation, and
 * a session that dies while the person sits on a page triggers none — so without this they are stranded
 * on a page that no longer works, with nothing said about it.
 */
@Injectable({ providedIn: 'root' })
export class SessionExit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  constructor() {
    this.auth.sessionEnded.pipe(takeUntilDestroyed()).subscribe(() => this.toLogin());
  }

  private toLogin(): void {
    const url = this.router.url;
    // Already on the login page (e.g. a refresh refused there): nothing to interrupt.
    if (url.split(/[?#]/)[0] === '/login') {
      return;
    }
    void this.router.navigate(['/login'], { queryParams: { returnUrl: url, ended: 1 } });
  }
}
