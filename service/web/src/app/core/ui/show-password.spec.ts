import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { translocoTesting } from '../../../testing/i18n';
import { valueOf } from '../narrator/describe';
import { ShowPassword } from './show-password';

@Component({
  imports: [ShowPassword],
  template: `<form (submit)="$event.preventDefault()">
    <input #field type="password" autocomplete="current-password" value="Secret1" />
    <app-show-password [for]="field" />
  </form>`,
})
class Host {}

describe('ShowPassword', () => {
  async function render() {
    TestBed.configureTestingModule({ imports: [Host, translocoTesting()] });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    return {
      fixture,
      form: el.querySelector('form')!,
      input: el.querySelector('input')!,
      button: el.querySelector('button')!,
    };
  }

  it('shows the password and hides it again, and its name says what it will do', async () => {
    const { fixture, input, button } = await render();
    expect(button.type).toBe('button');
    expect(button.getAttribute('aria-label')).toBe('Показати пароль');
    button.click();
    await fixture.whenStable();
    expect(input.type).toBe('text');
    expect(button.getAttribute('aria-label')).toBe('Сховати пароль');
    button.click();
    await fixture.whenStable();
    expect(input.type).toBe('password');
    expect(input.value).toBe('Secret1');
  });

  it('hides the password when the form is sent, so that the browser does not remember it', async () => {
    const { fixture, form, input, button } = await render();
    button.click();
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await fixture.whenStable();
    expect(input.type).toBe('password');
    expect(button.getAttribute('aria-label')).toBe('Показати пароль');
  });

  it('leaves the cursor in the field when it is pressed with a mouse', async () => {
    const { button } = await render();
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    button.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
  });

  it('keeps a shown password out of what the site says', async () => {
    const { input, button } = await render();
    button.click();
    expect(valueOf(input, (key) => key)).toBe('hiddenValue');
  });
});
