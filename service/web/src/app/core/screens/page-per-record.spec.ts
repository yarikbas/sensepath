import { Component, inject, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  Router,
  RouteReuseStrategy,
  provideRouter,
  withComponentInputBinding,
  withRouterConfig,
} from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { ConfigurationDraft } from '../configurations/draft';
import { PageAgain } from '../ui/page-again';
import { PagePerRecord } from './page-per-record';

let made = 0;

@Component({ template: '{{ id() }} {{ number }}' })
class RecordPage {
  readonly id = input('');
  protected readonly number = ++made;
  protected readonly router = inject(Router);
}

describe('PagePerRecord', () => {
  const now = vi.fn();
  const again = { isOpening: false };
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    made = 0;
    now.mockReset().mockReturnValue(null);
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'lazy/:id', loadComponent: () => Promise.resolve(RecordPage) },
            { path: ':kind/:id', component: RecordPage },
          ],
          withComponentInputBinding(),
          withRouterConfig({ onSameUrlNavigation: 'reload' }),
        ),
        { provide: RouteReuseStrategy, useClass: PagePerRecord },
        { provide: PageAgain, useValue: again },
        { provide: ConfigurationDraft, useValue: { now } },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  const go = async (url: string) => {
    await harness.navigateByUrl(url);
    return harness.routeNativeElement!.textContent;
  };

  it('makes the page anew for another record, and keeps it for a part of the same one', async () => {
    expect(await go('/support/t1')).toBe('t1 1');
    expect(await go('/support/t1?part=reply')).toBe('t1 1');
    expect(await go('/support/t2')).toBe('t2 2');
  });

  it.each(['lazy', 'support'])('opens a page of /%s once more when it failed', async (kind) => {
    expect(await go(`/${kind}/t1`)).toBe('t1 1');
    again.isOpening = true;
    try {
      expect(await go(`/${kind}/t1`)).toBe('t1 2');
    } finally {
      again.isOpening = false;
    }
  });

  it('keeps the page of a new configuration that has just been saved', async () => {
    expect(await go('/configurations/draft')).toBe('draft 1');
    now.mockReturnValue({ id: 'c1' });
    expect(await go('/configurations/c1')).toBe('c1 1');
    expect(await go('/configurations/draft')).toBe('draft 2');
    expect(await go('/configurations/c2')).toBe('c2 3');
  });
});
