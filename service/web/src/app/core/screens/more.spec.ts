import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { translocoTesting } from '../../../testing/i18n';
import { FakeSpeech } from '../../../testing/speech';
import { Narrator } from '../narrator/narrator';
import { SPEECH_OUTPUT } from '../voice/speech';
import { More, Paged } from './more';

const all = signal<readonly string[]>([]);

@Component({
  imports: [More],
  template: `
    <main id="main-content">
      <h1>Предмети</h1>
      <ul>
        @for (name of list.shown(); track name) {
          <li>
            <button>{{ name }}</button>
          </li>
        }
      </ul>
      <app-more [list]="list" />
    </main>
  `,
})
class Page {
  readonly list = new Paged(all);
}

describe('Paged', () => {
  const speech = new FakeSpeech();

  async function open(names: string) {
    all.set([...names]);
    speech.said = [];
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [{ provide: SPEECH_OUTPUT, useValue: speech }],
    });
    const fixture = TestBed.createComponent(Page);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    await fixture.whenStable();
    const names_ = () =>
      [...el.querySelectorAll('li')].map((li) => li.textContent!.trim()).join('');
    const more = () => el.querySelector<HTMLButtonElement>('.more');
    const press = async () => {
      more()!.click();
      await fixture.whenStable();
    };
    return { fixture, el, shown: names_, more, press };
  }

  it('shows a short list whole', async () => {
    const { shown, more } = await open('абвг');
    expect(shown()).toBe('абвг');
    expect(more()).toBeNull();
  });

  it('turns to the next four and in the end to the beginning', async () => {
    const { el, shown, more, press } = await open('абвгґдеєж');
    expect(more()!.textContent).toContain('5');
    await press();
    expect(shown()).toBe('ґдеє');
    expect(document.activeElement).toBe(el.querySelector('li button'));
    await press();
    expect(shown()).toBe('ж');
    await press();
    expect(shown()).toBe('абвг');
    expect(speech.said).toEqual([]);
  });

  it('stays in its place when something is removed', async () => {
    const { fixture, shown, press } = await open('абвгґд');
    await press();
    all.set([...'абвгґ']);
    await fixture.whenStable();
    expect(shown()).toBe('ґ');
    all.set([...'абвг']);
    await fixture.whenStable();
    expect(shown()).toBe('абвг');
  });

  it('tells the new things with their keys where the site reads itself', async () => {
    const { press } = await open('абвгґ');
    TestBed.inject(Narrator).set(true);
    await press();
    expect(speech.said).toEqual(['Предмети. Кнопка 1: «ґ». Кнопка 2: «Показати спочатку».']);
  });
});
