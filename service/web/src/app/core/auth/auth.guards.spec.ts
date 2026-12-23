import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  Router,
  RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';
import { signal } from '@angular/core';
import { areaGuard, authGuard, guestGuard } from './auth.guards';
import { AuthService } from './auth.service';
import { Role } from './auth.models';

class FakeAuth {
  readonly isAuthenticated = signal(false);
  roles: Role[] = [];
  hasAnyRole(roles: readonly Role[]): boolean {
    return roles.some((r) => this.roles.includes(r));
  }
}

describe('route guards', () => {
  let auth: FakeAuth;
  const route = {} as ActivatedRouteSnapshot;
  const state = { url: '/profile' } as RouterStateSnapshot;

  beforeEach(() => {
    auth = new FakeAuth();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AuthService, useValue: auth }],
    });
  });

  const run = <T>(fn: () => T): T => TestBed.runInInjectionContext(fn);
  const serialize = (r: unknown) => TestBed.inject(Router).serializeUrl(r as UrlTree);

  it('authGuard sends guests to login and remembers where they wanted to go', () => {
    expect(serialize(run(() => authGuard(route, state)))).toBe('/login?returnUrl=%2Fprofile');
  });

  it('authGuard lets signed-in people through', () => {
    auth.isAuthenticated.set(true);
    expect(run(() => authGuard(route, state))).toBe(true);
  });

  it('guestGuard sends signed-in people home', () => {
    auth.isAuthenticated.set(true);
    expect(serialize(run(() => guestGuard(route, state)))).toBe('/');
  });

  it('areaGuard allows matching modes only and says which page was closed', () => {
    auth.isAuthenticated.set(true);
    auth.roles = ['support'];
    expect(run(() => areaGuard('users')(route, state))).toBe(true);
    expect(serialize(run(() => areaGuard('admin')(route, state)))).toBe('/?closed=admin');
  });

  it('areaGuard sends guests to login', () => {
    expect(serialize(run(() => areaGuard('admin')(route, state)))).toBe(
      '/login?returnUrl=%2Fprofile',
    );
  });
});
