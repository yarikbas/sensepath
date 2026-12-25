import { FormControl, FormGroupDirective, Validators } from '@angular/forms';
import { WrongAnswer } from './wrong-answer';

describe('WrongAnswer', () => {
  const matcher = new WrongAnswer();
  const form = (submitted: boolean) => ({ submitted }) as FormGroupDirective;

  it('says nothing about a field the person has only passed by', () => {
    const control = new FormControl('', Validators.required);
    control.markAsTouched();
    expect(matcher.isErrorState(control, form(false))).toBe(false);
    expect(matcher.isErrorState(control, null)).toBe(false);
    expect(matcher.isErrorState(control, form(true))).toBe(true);
  });

  it('shows what is wrong with a text after the person has left it', () => {
    const control = new FormControl('olena', Validators.email);
    control.markAsDirty();
    expect(matcher.isErrorState(control, form(false))).toBe(false);
    control.markAsTouched();
    expect(matcher.isErrorState(control, form(false))).toBe(true);
    control.setValue('olena@example.com');
    expect(matcher.isErrorState(control, form(true))).toBe(false);
    expect(matcher.isErrorState(null, form(true))).toBe(false);
  });
});
