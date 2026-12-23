import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { translocoTesting } from '../../../testing/i18n';
import { AssistantSwitch } from '../../core/assistant/assistant-switch';
import { Narrator } from '../../core/narrator/narrator';
import { SiteVoicePage } from './site-voice.page';

describe('SiteVoicePage', () => {
  it('lets the person choose who reads the site', () => {
    const readWith = vi.fn();
    TestBed.configureTestingModule({
      imports: [SiteVoicePage, translocoTesting()],
      providers: [
        { provide: Narrator, useValue: { hasOwnReader: signal(false) } },
        { provide: AssistantSwitch, useValue: { readWith } },
      ],
    });
    const fixture = TestBed.createComponent(SiteVoicePage);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const [self, own] = el.querySelectorAll('input');
    expect(self.checked).toBe(true);
    own.click();
    expect(readWith).toHaveBeenLastCalledWith(true);
    self.click();
    expect(readWith).toHaveBeenLastCalledWith(false);
  });
});
