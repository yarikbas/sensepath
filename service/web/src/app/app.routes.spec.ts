import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  Router,
  RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';
import { fakeAuth } from '../testing/auth';
import { startGuard } from './app.routes';
import { AuthService } from './core/auth/auth.service';

describe('startGuard', () => {
  it('leads an annotator to their first page and takes along what was closed', () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AuthService, useValue: fakeAuth('annotator') }],
    });
    const route = { queryParams: { closed: 'training' } } as unknown as ActivatedRouteSnapshot;
    const to = TestBed.runInInjectionContext(() => startGuard(route, {} as RouterStateSnapshot));
    expect(TestBed.inject(Router).serializeUrl(to as UrlTree)).toBe('/labeling?closed=training');
  });
});
