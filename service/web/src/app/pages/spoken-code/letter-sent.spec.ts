import { TestBed } from '@angular/core/testing';
import { translocoTesting } from '../../../testing/i18n';
import { textOf } from '../../core/narrator/reading-order';
import { LetterSent } from './letter-sent';

describe('LetterSent', () => {
  it('shows the address, but leaves it out of what is said', () => {
    TestBed.configureTestingModule({ imports: [LetterSent, translocoTesting()] });
    const fixture = TestBed.createComponent(LetterSent);
    fixture.componentRef.setInput('email', 'olena@example.com');
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).querySelector('#letter-sent')!;
    expect(text.textContent).toContain('olena@example.com');
    expect(textOf(text)).toMatch(
      /^Ми надіслали вам лист\. .*Спам»\. Якщо акаунта .*зареєструйтеся\.$/,
    );

    fixture.componentRef.setInput('known', true);
    fixture.detectChanges();
    expect(textOf(text)).toMatch(/Спам»\.$/);
  });
});
