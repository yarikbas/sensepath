import { LiveAnnouncer } from '@angular/cdk/a11y';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { translocoTesting } from '../../../testing/i18n';
import { Narrator } from '../narrator/narrator';
import { Flash, FlashPlace } from './flash';

describe('FlashPlace', () => {
  const announcer = { announce: vi.fn() };
  const on = signal(false);

  function setup() {
    announcer.announce.mockClear();
    TestBed.configureTestingModule({
      imports: [FlashPlace, translocoTesting()],
      providers: [
        { provide: LiveAnnouncer, useValue: announcer },
        { provide: Narrator, useValue: { on } },
      ],
    });
    const flash = TestBed.inject(Flash);
    return { flash, open: () => TestBed.createComponent(FlashPlace) };
  }

  it('shows the message on the next page and only there', () => {
    on.set(false);
    const { flash, open } = setup();
    flash.show('common.notFound');
    const page = open();
    page.detectChanges();
    expect(page.nativeElement.querySelector('[role=status]').textContent).toBe(
      'Не знайдено або немає доступу.',
    );
    expect(announcer.announce).toHaveBeenCalledWith('Не знайдено або немає доступу.');
    page.destroy();
    const next = open();
    next.detectChanges();
    expect(next.nativeElement.textContent.trim()).toBe('');
  });

  it('leaves the voice to the site when it reads itself', () => {
    on.set(true);
    const { flash, open } = setup();
    flash.show('common.notFound');
    open().detectChanges();
    expect(announcer.announce).not.toHaveBeenCalled();
  });
});
