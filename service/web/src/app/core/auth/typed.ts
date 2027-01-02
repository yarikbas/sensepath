import { AbstractControl, ValidationErrors, ValidatorFn, Validators } from '@angular/forms';

/** An address a letter can come to: "olena@gmail" looks like one and is not. */
export function mailAddress(control: AbstractControl<string>): ValidationErrors | null {
  const { value } = control;
  return (
    Validators.email(control) ??
    (value && !/\.[^.\s]{2,}$/.test(value.trim()) ? { email: true } : null)
  );
}

/** Something has to be written besides spaces. */
export function notBlank({ value }: AbstractControl<string>): ValidationErrors | null {
  return value.trim() ? null : { required: true };
}

/** The rules of the identity service, by the codes it uses itself. It checks them once more. */
const RULES: readonly [string, RegExp][] = [
  ['PasswordTooShort', /.{8}/s],
  ['PasswordRequiresLower', /[a-z]/],
  ['PasswordRequiresUpper', /[A-Z]/],
  ['PasswordRequiresDigit', /[0-9]/],
];

/** Tells at once what a password lacks, in the words of `describe`, and not after the last question. */
export function goodPassword(describe: (codes: readonly string[]) => string): ValidatorFn {
  return ({ value }: AbstractControl<string>) => {
    const broken = value ? RULES.filter(([, rule]) => !rule.test(value)).map(([code]) => code) : [];
    return broken.length > 0 ? { rules: describe(broken) } : null;
  };
}
