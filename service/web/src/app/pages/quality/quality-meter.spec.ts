import { TestBed } from '@angular/core/testing';
import { translocoTesting } from '../../../testing/i18n';
import { QualityMeter } from './quality-meter';

describe('QualityMeter', () => {
  async function setup(value: number) {
    TestBed.configureTestingModule({ imports: [translocoTesting()] });
    const fixture = TestBed.createComponent(QualityMeter);
    fixture.componentRef.setInput('name', 'знаходить');
    fixture.componentRef.setInput('value', value);
    fixture.componentRef.setInput('least', 0.5);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('says in words that the number is too low', async () => {
    const el = await setup(0.31);
    expect(el.textContent).toMatch(/знаходить\s*31%\s*Замало, потрібно 50%/);
    expect(el.classList).toContain('low');
    expect(el.querySelector('.track')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('says that it is enough, also at the very border', async () => {
    const el = await setup(0.5);
    expect(el.textContent).toContain('Досить, потрібно 50%');
    expect(el.classList).not.toContain('low');
  });
});
