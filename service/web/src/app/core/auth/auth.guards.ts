import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { ACCESS, Area } from './access';
import { Role } from './auth.models';
import { AuthService } from './auth.service';

const toLogin = (returnUrl: string) =>
  inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl } });

/** Only signed-in people. */
export const authGuard: CanActivateFn = (_route, state) =>
  inject(AuthService).isAuthenticated() ? true : toLogin(state.url);

/** Only guests (login and registration pages). */
export const guestGuard: CanActivateFn = () =>
  inject(AuthService).isAuthenticated() ? inject(Router).createUrlTree(['/']) : true;

/** Only people with at least one of the roles. The home page explains to the others; the server checks again. */
export const roleGuard =
  (...roles: Role[]): CanActivateFn =>
  (_route, state) => {
    const auth = inject(AuthService);
    if (!auth.isAuthenticated()) {
      return toLogin(state.url);
    }
    return auth.hasAnyRole(roles)
      ? true
      : inject(Router).createUrlTree(['/'], { queryParams: { closed: true } });
  };

/** Only people whose roles open this part of the site. */
export const areaGuard = (area: Area): CanActivateFn => roleGuard(...ACCESS[area]);
