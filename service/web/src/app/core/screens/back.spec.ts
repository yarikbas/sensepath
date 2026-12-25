import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { fakeAuth } from '../../../testing/auth';
import { AuthService } from '../auth/auth.service';
import { Back } from './back';

@Component({ template: '' })
class Blank {}

describe('Back', () => {
  const auth = fakeAuth('user');
  let back: Back;
  let router: Router;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', title: 'pages.home', component: Blank },
          { path: 'device', title: 'pages.device', component: Blank },
          { path: 'device/model/items', title: 'pages.items', component: Blank },
          { path: 'datasets/:id', title: 'pages.item', component: Blank },
          { path: 'not-there', title: 'pages.notFound', component: Blank },
        ]),
        { provide: AuthService, useValue: auth },
      ],
    });
    back = TestBed.inject(Back);
    router = TestBed.inject(Router);
  });

  async function goBack(): Promise<string> {
    back.go();
    await new Promise((r) => setTimeout(r));
    return router.url;
  }

  it('leads one level up and from the menu to the home page', async () => {
    await router.navigateByUrl('/device');
    expect(back.way()).toEqual({ title: 'pages.home', path: '/', part: null });
    expect(await goBack()).toBe('/');
    expect(back.way()).toBeNull();
    expect(await goBack()).toBe('/');
    await router.navigateByUrl('/not-there');
    expect(await goBack()).toBe('/');
  });

  it('returns to the part of the page a thing was opened from', async () => {
    await router.navigateByUrl('/device/model/items?part=own');
    await router.navigateByUrl('/datasets/d1');
    expect(back.way()?.title).toBe('pages.items');
    expect(await goBack()).toBe('/device/model/items?part=own');
  });

  it('closes the open part first', async () => {
    await router.navigateByUrl('/device/model/items?part=own');
    const close = back.opened({ earlier: () => null });
    expect(back.way()).toEqual({ title: null, path: '/device/model/items', part: null });
    expect(await goBack()).toBe('/device/model/items');
    close();
    expect(back.way()?.path).toBe('/device/model');
  });
});
