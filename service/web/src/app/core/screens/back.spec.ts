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
          { path: 'items', title: 'pages.items', component: Blank },
          { path: 'items/new', title: 'pages.itemNew', component: Blank },
          { path: 'items/:id', title: 'pages.item', component: Blank },
          { path: 'configurations/:id', title: 'pages.configuration', component: Blank },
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
    await router.navigateByUrl('/items?part=own');
    await router.navigateByUrl('/items/d1');
    expect(back.way()?.title).toBe('pages.items');
    expect(await goBack()).toBe('/items?part=own');
  });

  it('keeps what a thing is made for on the way back through its questions', async () => {
    await router.navigateByUrl('/items/new?name=Чашка&for=c1&part=kind');
    const close = back.opened({ earlier: () => 'name' });
    expect(await goBack()).toContain('for=c1');
    expect(router.url).toContain('name=');
    expect(router.url).toContain('part=name');
    close();

    expect(back.way()).toEqual({
      title: 'pages.configuration',
      path: '/configurations/c1',
      part: null,
    });
    expect(await goBack()).toBe('/configurations/c1');
  });

  it('closes the open part first', async () => {
    await router.navigateByUrl('/items?part=own');
    const close = back.opened({ earlier: () => null });
    expect(back.way()).toEqual({ title: null, path: '/items', part: null });
    expect(await goBack()).toBe('/items');
    close();
    expect(back.way()?.path).toBe('/');
  });

  it('closes the window over the page first', async () => {
    await router.navigateByUrl('/device');
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'alertdialog');
    dialog.addEventListener('keydown', (e) => e.key === 'Escape' && dialog.remove());
    document.body.append(dialog);
    expect(await goBack()).toBe('/device');
    expect(dialog.isConnected).toBe(false);
    expect(await goBack()).toBe('/');
  });
});
