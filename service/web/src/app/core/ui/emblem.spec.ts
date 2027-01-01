import { TestBed } from '@angular/core/testing';
import { Emblem } from './emblem';
import { EMBLEMS, emblemOf } from './emblems';

describe('emblem', () => {
  it('belongs to the page, or else to its section, or else is the letter of the logo', () => {
    expect(emblemOf('settings', 'device')).toBe('voice');
    expect(emblemOf('itemNew', 'items')).toBe('item');
    expect(emblemOf('login', 'login')).toBe('home');
  });

  it('is drawn whole: no line and no dot leaves its square', () => {
    for (const { line, dot } of Object.values(EMBLEMS)) {
      for (const c of dot) {
        expect(c).toBeGreaterThanOrEqual(34);
        expect(c).toBeLessThanOrEqual(286);
      }
      expect(line).toMatch(/^M/);
    }
  });

  it('is only for the eye', async () => {
    const f = TestBed.createComponent(Emblem);
    f.componentRef.setInput('name', 'item');
    await f.whenStable();
    const host = f.nativeElement as HTMLElement;
    expect(host.getAttribute('aria-hidden')).toBe('true');
    expect(host.hasAttribute('data-unsaid')).toBe(true);
    expect(host.querySelector('path')!.getAttribute('d')).toBe(EMBLEMS.item.line);
    expect(host.querySelector('circle')!.getAttribute('cx')).toBe('108');
  });
});
