import { FormControl } from '@angular/forms';
import { goodPassword, mailAddress, notBlank } from './typed';

describe('what people type to sign in', () => {
  it.each([
    ['olena@example.com', true],
    ['olena@mail.example.co', true],
    ['', true],
    ['olena@gmail', false],
    ['olena@gmail.', false],
    ['olena@gmail.c', false],
    ['olena', false],
  ])('address %s: %s', (value, isGood) => {
    expect(mailAddress(new FormControl(value, { nonNullable: true })) === null).toBe(isGood);
  });

  it('takes spaces for no answer', () => {
    expect(notBlank(new FormControl('  ', { nonNullable: true }))).toEqual({ required: true });
    expect(notBlank(new FormControl(' Олена', { nonNullable: true }))).toBeNull();
  });

  it.each([
    ['Secret123', null],
    ['', null],
    ['secret', { rules: 'PasswordTooShort PasswordRequiresUpper PasswordRequiresDigit' }],
    ['Пароль123', { rules: 'PasswordRequiresLower PasswordRequiresUpper' }],
  ])('password %s', (value, errors) => {
    const validator = goodPassword((codes) => codes.join(' '));
    expect(validator(new FormControl(value))).toEqual(errors);
  });
});
