import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouteReuseStrategy, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { translocoTesting } from '../../../testing/i18n';
import { ConfigurationDraft } from '../configurations/draft';
import { PagePerRecord } from '../screens/page-per-record';
import { PageError } from './page-error';

let made = 0;
let error = '';

@Component({
  imports: [PageError],
  template: '<i>{{ number }}</i><app-page-error [error]="error" />',
})
class BrokenPage {
  protected readonly number = ++made;
  protected readonly error = error;
}

describe('PageError', () => {
  async function open(key: string) {
    made = 0;
    error = key;
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        provideRouter([{ path: 'page/:id', component: BrokenPage }]),
        { provide: RouteReuseStrategy, useClass: PagePerRecord },
        { provide: ConfigurationDraft, useValue: { now: () => null } },
      ],
    });
    const harness = await RouterTestingHarness.create('/page/1?part=add');
    const settle = async () => {
      await new Promise((r) => setTimeout(r));
      harness.detectChanges();
    };
    const number = () => harness.routeNativeElement!.querySelector('i')!.textContent;
    return { harness, settle, number };
  }

  it('makes the page anew when asked and when the connection is back', async () => {
    const { harness, settle, number } = await open('common.networkError');
    expect(harness.routeNativeElement!.textContent).toContain('тимчасово недоступний');
    harness.routeNativeElement!.querySelector<HTMLElement>('.retry')!.click();
    await settle();
    expect(number()).toBe('2');
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(number()).toBe('3');
  });

  it('does not offer to look again for what does not exist', async () => {
    const { harness, settle, number } = await open('common.notFound');
    expect(harness.routeNativeElement!.querySelector('.retry')).toBeNull();
    window.dispatchEvent(new Event('online'));
    await settle();
    expect(number()).toBe('1');
  });
});
