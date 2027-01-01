import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { translocoTesting } from '../../../testing/i18n';
import { AssistantSwitch } from '../../core/assistant/assistant-switch';
import { SiteLanguage } from '../../core/i18n/site-language';
import { Narrator } from '../../core/narrator/narrator';
import { PageVoiceHandler, VoiceControlService } from '../../core/voice/voice-control.service';
import { SiteVoicePage } from './site-voice.page';

describe('SiteVoicePage', () => {
  const readWith = vi.fn();
  const language = { current: () => 'uk', choose: vi.fn() };

  let hear: PageVoiceHandler;
  const setPageHandler = (handler: PageVoiceHandler) => {
    hear = handler;
    return () => undefined;
  };

  function setup(): HTMLElement {
    TestBed.configureTestingModule({
      imports: [SiteVoicePage, translocoTesting()],
      providers: [
        { provide: Narrator, useValue: { hasOwnReader: signal(false) } },
        { provide: AssistantSwitch, useValue: { readWith } },
        { provide: SiteLanguage, useValue: language },
        { provide: VoiceControlService, useValue: { setPageHandler } },
      ],
    });
    const fixture = TestBed.createComponent(SiteVoicePage);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('defaults to detailed explanations and remembers the shorter option', () => {
    localStorage.clear();
    const [full, short] = setup().querySelectorAll<HTMLInputElement>('.detail input');
    expect(full.checked).toBe(true);
    short.click();
    expect(localStorage.getItem('sensepath.detail')).toBe('short');
    localStorage.clear();
  });

  it('lets the person choose the language', () => {
    const [uk, en] = setup().querySelectorAll<HTMLInputElement>('.language input');
    expect([uk.checked, en.checked]).toEqual([true, false]);
    expect(en.closest('label')!.lang).toBe('en');
    en.click();
    expect(language.choose).toHaveBeenCalledWith('en');
  });

  it('takes the name of a language in the language that is spoken', () => {
    setup();
    language.choose.mockClear();
    expect(hear('англійська')).toBe('');
    expect(language.choose).toHaveBeenCalledWith('en');
    expect(hear('українська')).toContain('уже');
    expect(hear('німецька')).toBeNull();
  });

  it('lets the person choose who reads the site', () => {
    const [self, own] = setup().querySelectorAll<HTMLInputElement>('.reader input');
    expect(self.checked).toBe(true);
    own.click();
    expect(readWith).toHaveBeenLastCalledWith(true);
    self.click();
    expect(readWith).toHaveBeenLastCalledWith(false);
  });
});
