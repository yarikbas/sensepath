import { TestBed } from '@angular/core/testing';
import { Router, provideRouter, withNavigationErrorHandler } from '@angular/router';
import { Component, inject } from '@angular/core';
import { LostPage } from './lost-page';

@Component({ template: '' })
class Blank {}

describe('LostPage', () => {
  let isThere: boolean;
  let lost: LostPage;
  let load: ReturnType<typeof vi.fn>;
  const online = (is: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(is);

  beforeEach(() => {
    sessionStorage.clear();
    isThere = false;
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            {
              path: 'far',
              loadComponent: () =>
                isThere ? Promise.resolve(Blank) : Promise.reject(new TypeError('Failed to fetch')),
            },
          ],
          withNavigationErrorHandler((e) => inject(LostPage).onError(e)),
        ),
      ],
    });
    lost = TestBed.inject(LostPage);
    load = vi.fn();
    Object.assign(lost, { load });
  });

  afterEach(() => vi.restoreAllMocks());

  const go = () =>
    TestBed.inject(Router)
      .navigateByUrl('/far')
      .catch(() => false);

  it('tells that the page has not come, and opens it when the internet is back', async () => {
    online(false);
    await go();
    expect(lost.url()).toBe('/far');
    expect(load).not.toHaveBeenCalled();
    isThere = true;
    window.dispatchEvent(new Event('online'));
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/far'));
    expect(lost.url()).toBeNull();
  });

  it('loads the site anew after an update, but not for ever', async () => {
    online(true);
    await go();
    expect(load).toHaveBeenCalledWith('/far');
    expect(lost.url()).toBeNull();
    await go();
    expect(load).toHaveBeenCalledTimes(1);
    expect(lost.url()).toBe('/far');
  });
});
