import { Component, DestroyRef, OnInit, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { TranslocoPipe } from '@jsverse/transloco';
import { Icon } from './icon';

/**
 * The eye in a password field; its press does not reach the field, which would take the focus. Put it right after the field and name the field in `for`.
 */
@Component({
  selector: 'app-show-password',
  imports: [Icon, MatButtonModule, TranslocoPipe],
  template: `
    <button
      mat-icon-button
      type="button"
      [attr.aria-label]="(shown() ? 'auth.hidePassword' : 'auth.showPassword') | transloco"
      (mousedown)="$event.preventDefault()"
      (click)="show(!shown()); $event.stopPropagation()"
    >
      <app-icon [name]="shown() ? 'hide' : 'show'" />
    </button>
  `,
})
export class ShowPassword implements OnInit {
  readonly for = input.required<HTMLInputElement>();
  protected readonly shown = signal(false);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    // A browser may remember what was sent as plain text and offer it to the next person.
    const form = this.for().form;
    const hide = () => this.show(false);
    form?.addEventListener('submit', hide);
    this.destroyRef.onDestroy(() => form?.removeEventListener('submit', hide));
  }

  protected show(shown: boolean): void {
    this.for().type = shown ? 'text' : 'password';
    this.shown.set(shown);
  }
}
