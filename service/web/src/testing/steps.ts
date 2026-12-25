import { ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Parts } from '../app/core/screens/parts';

/** Presses "Next" on every question of the form and then the button that sends it. */
export async function sendForm(fixture: ComponentFixture<unknown>): Promise<void> {
  const el = fixture.nativeElement as HTMLElement;
  const question = () => el.querySelector('app-parts .step')?.textContent;
  for (let before: string | null | undefined; ;) {
    const isLast = !el.querySelector('button[type=submit]')?.matches('[data-next]');
    before = question();
    el.querySelector('form')!.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    if (isLast || question() === before) {
      return;
    }
  }
}

/** Opens one part of a page; the others stay hidden and cannot have the focus. */
export async function openPart(fixture: ComponentFixture<unknown>, id: string): Promise<void> {
  const parts: Parts = fixture.debugElement.query(By.directive(Parts)).componentInstance;
  parts.open(id);
  await fixture.whenStable();
  fixture.detectChanges();
}
