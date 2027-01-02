import { LiveAnnouncer } from '@angular/cdk/a11y';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { translocoTesting } from '../../../testing/i18n';
import { Narrator } from '../narrator/narrator';
import { Flash, FlashPlace } from './flash';

@Component({ template: '' })
class Blank {}

describe('FlashPlace', () => {
  const announcer = { announce: vi.fn() };
  const on = signal(false);
  let router: Router;

  async function setup() {
    announcer.announce.mockClear();
    TestBed.configureTestingModule({
      imports: [FlashPlace, translocoTesting()],
      providers: [
        provideRouter([
          { path: 'a', component: Blank },
          { path: 'b', component: Blank },
          { path: 'c', component: Blank },
        ]),
        { provide: LiveAnnouncer, useValue: announcer },
        { provide: Narrator, useValue: { on } },
      ],
    });
    router = TestBed.inject(Router);
    await router.navigateByUrl('/a');
    const flash = TestBed.inject(Flash);
    const open = () => {
      const place = TestBed.createComponent(FlashPlace);
      place.detectChanges();
      return place;
    };
    return { flash, open };
  }

  const text = (place: { nativeElement: HTMLElement; detectChanges(): void }) => {
    place.detectChanges();
    return place.nativeElement.textContent!.trim();
  };

  it('shows the message on the next page and only there', async () => {
    on.set(false);
    const { flash, open } = await setup();
    const old = open();
    flash.show('common.notFound');
    // The page that is being left does not show what is meant for the next one.
    expect(text(old)).toBe('');
    old.destroy();

    await router.navigateByUrl('/b');
    const next = open();
    expect(text(next)).toBe('Не знайдено або немає доступу.');
    expect(announcer.announce).toHaveBeenCalledTimes(1);
    // A question of that page changes its address, not the page.
    await router.navigateByUrl('/b?part=name');
    expect(text(next)).toBe('Не знайдено або немає доступу.');

    await router.navigateByUrl('/c');
    expect(text(open())).toBe('');
  });

  it('shows it on a page that the router keeps when its address changes', async () => {
    on.set(false);
    const { flash, open } = await setup();
    const page = open();
    flash.show('common.notFound');

    await router.navigateByUrl('/b');

    expect(text(page)).toBe('Не знайдено або немає доступу.');
    expect(announcer.announce).toHaveBeenCalledTimes(1);
  });

  it('shows at once what came of an action that stays on its page', async () => {
    on.set(false);
    const { flash, open } = await setup();
    const page = open();

    flash.show('common.notFound', undefined, { here: true });

    expect(text(page)).toBe('Не знайдено або немає доступу.');
    await router.navigateByUrl('/b');
    expect(text(open())).toBe('');
  });

  it('leaves the voice to the site when it reads itself', async () => {
    on.set(true);
    const { flash, open } = await setup();
    flash.show('common.notFound');
    open();
    expect(announcer.announce).not.toHaveBeenCalled();
  });
});
