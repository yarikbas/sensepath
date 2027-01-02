import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { AuthService } from './auth.service';
import { SessionExit } from './session-exit';

@Component({ template: '' })
class EmptyPage {}

describe('SessionExit', () => {
  let ended: Subject<void>;
  let router: Router;

  beforeEach(() => {
    ended = new Subject<void>();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: EmptyPage },
          { path: 'login', component: EmptyPage },
          { path: 'datasets/:id', component: EmptyPage },
        ]),
        { provide: AuthService, useValue: { sessionEnded: ended.asObservable() } },
      ],
    });
    router = TestBed.inject(Router);
    TestBed.inject(SessionExit);
  });

  it('sends the person to the login page, keeping where they were, when the session ends', async () => {
    await router.navigateByUrl('/datasets/7');

    ended.next(); // fires the redirect
    await new Promise((r) => setTimeout(r)); // let the navigation settle

    expect(router.url).toBe('/login?returnUrl=%2Fdatasets%2F7&ended=1');
  });

  it('does nothing when the person is already on the login page', async () => {
    await router.navigateByUrl('/login');

    ended.next();
    await new Promise((r) => setTimeout(r));

    expect(router.url).toBe('/login');
  });
});
