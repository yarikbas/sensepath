import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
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

/** Only people with at least one of the roles. The server checks roles again. */
export const roleGuard =
  (...roles: Role[]): CanActivateFn =>
  (_route, state) => {
    const auth = inject(AuthService);
    if (!auth.isAuthenticated()) {
      return toLogin(state.url);
    }
    return auth.hasAnyRole(roles) ? true : inject(Router).createUrlTree(['/']);
  };
