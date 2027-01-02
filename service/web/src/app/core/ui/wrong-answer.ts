import { Injectable } from '@angular/core';
import { AbstractControl, FormGroupDirective, NgForm } from '@angular/forms';
import { ErrorStateMatcher } from '@angular/material/core';

/** Whoever walks past an empty field has made no mistake: it is one only when the form is sent. */
@Injectable({ providedIn: 'root' })
export class WrongAnswer implements ErrorStateMatcher {
  isErrorState(control: AbstractControl | null, form: FormGroupDirective | NgForm | null): boolean {
    return !!control?.invalid && ((control.touched && control.dirty) || !!form?.submitted);
  }
}
