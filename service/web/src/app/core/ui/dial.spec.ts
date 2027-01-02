import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Dial } from './dial';

@Component({
  imports: [Dial],
  template: `
    <app-dial [of]="slider" [value]="value()" [min]="0.2" [max]="1" [times]="100" unit="%" />
    <input #slider type="range" min="0.2" max="1" step="0.05" [value]="value()" />
  `,
})
class Page {
  readonly value = signal(0.6);
}

describe('Dial', () => {
  async function setup() {
    const fixture = TestBed.createComponent(Page);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const shown = () => [
      el.querySelector('b')!.textContent,
      el.querySelectorAll('.on').length,
      el.querySelector('input')!.style.getPropertyValue('--part'),
    ];
    return { fixture, el, shown };
  }

  it('shows the value, the bars up to it and the filled part of the slider', async () => {
    const { fixture, el, shown } = await setup();
    expect(el.querySelector('app-dial')!.getAttribute('aria-hidden')).toBe('true');
    expect(shown()).toEqual(['60%', 5, '50%']);
    fixture.componentInstance.value.set(1);
    await fixture.whenStable();
    expect(shown()).toEqual(['100%', 9, '100%']);
  });

  it('follows the finger before the value is taken', async () => {
    const { fixture, el, shown } = await setup();
    const slider = el.querySelector('input')!;
    slider.value = '0.2';
    slider.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(shown()).toEqual(['20%', 1, '0%']);
  });
});
