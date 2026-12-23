import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Area, canOpen } from './access';
import { AuthService } from './auth.service';

const toLogin = (returnUrl: string) =>
  inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl } });

/** Only signed-in people. */
export const authGuard: CanActivateFn = (_route, state) =>
  inject(AuthService).isAuthenticated() ? true : toLogin(state.url);

/** Only guests (login and registration pages). */
export const guestGuard: CanActivateFn = () =>
  inject(AuthService).isAuthenticated() ? inject(Router).createUrlTree(['/']) : true;

/** Only in a mode that has this part of the site. The home page explains to the others; the server checks again. */
export const areaGuard =
  (area: Area): CanActivateFn =>
  (_route, state) => {
    const auth = inject(AuthService);
    if (!auth.isAuthenticated()) {
      return toLogin(state.url);
    }
    return canOpen(auth, area)
      ? true
      : inject(Router).createUrlTree(['/'], { queryParams: { closed: area } });
  };
