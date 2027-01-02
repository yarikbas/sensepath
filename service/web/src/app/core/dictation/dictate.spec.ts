import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { translocoTesting } from '../../../testing/i18n';
import { fakeAuth } from '../../../testing/auth';
import { AuthService } from '../auth/auth.service';
import { Role } from '../auth/auth.models';
import { VoiceControlService } from '../voice/voice-control.service';
import { Dictate } from './dictate';

@Component({
  imports: [Dictate],
  template: `<label>Назва <span aria-hidden="true">*</span><input #name /></label>
    <app-dictate [for]="name" />`,
})
class Host {}

describe('Dictate', () => {
  const voice = {
    supported: true,
    dictating: signal<HTMLElement | null>(null),
    hears: (field: HTMLElement) => voice.dictating() === field,
    dictate: vi.fn(),
  };

  async function render(mode?: Role) {
    TestBed.configureTestingModule({
      imports: [Host, translocoTesting()],
      providers: [
        { provide: VoiceControlService, useValue: voice },
        { provide: AuthService, useValue: fakeAuth(mode) },
      ],
    });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  beforeEach(() => {
    voice.supported = true;
    voice.dictating.set(null);
    voice.dictate.mockClear();
  });

  it('says which field it is for and starts dictation there', async () => {
    const { fixture, el } = await render();
    const button = el.querySelector('button')!;
    expect(button.getAttribute('aria-label')).toBe('Диктувати: Назва');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    button.click();
    expect(voice.dictate).toHaveBeenCalledWith(el.querySelector('input'));

    voice.dictating.set(el.querySelector('input'));
    await fixture.whenStable();
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });

  it('is not shown where the browser does not recognise speech', async () => {
    voice.supported = false;
    const { el } = await render();
    expect(el.querySelector('button')).toBeNull();
  });

  it.each(['helper', 'annotator'] as const)(
    'is not shown to those who work without the assistant (%s)',
    async (mode) => {
      const { el } = await render(mode);
      expect(el.querySelector('button')).toBeNull();
    },
  );
});
