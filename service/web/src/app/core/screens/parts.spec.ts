import { Component, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { translocoTesting } from '../../../testing/i18n';
import { FakeSpeech } from '../../../testing/speech';
import { SPEECH_OUTPUT } from '../voice/speech';
import { Part, Parts } from './parts';

@Component({
  imports: [Parts, Part],
  template: `
    <app-parts>
      <section appPart="pair" partTitle="devices.pairTitle">new</section>
      <section appPart="list" partTitle="devices.listTitle"><h2>mine</h2></section>
    </app-parts>
  `,
})
class Sections {}

@Component({
  imports: [Parts, Part, ReactiveFormsModule],
  template: `
    <app-parts steps>
      <div appPart="name" partTitle="auth.displayName" [partControl]="name">
        <input id="name" [formControl]="name" />
      </div>
      <div appPart="email" partTitle="auth.email" [partControl]="email">
        <input id="email" [formControl]="email" />
      </div>
    </app-parts>
  `,
})
class Questions {
  readonly name = new FormControl('', Validators.required);
  readonly email = new FormControl('', Validators.required);
  readonly parts = viewChild.required(Parts);
}

describe('Parts', () => {
  async function open(url: string) {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        { provide: SPEECH_OUTPUT, useValue: new FakeSpeech() },
        provideRouter([
          { path: 'devices', component: Sections },
          { path: 'register', component: Questions },
        ]),
      ],
    });
    const harness = await RouterTestingHarness.create(url);
    const el = harness.routeNativeElement!;
    document.body.append(harness.fixture.nativeElement);
    const shown = () =>
      [...el.querySelectorAll<HTMLElement>('[appPart]')]
        .filter((part) => !part.hidden)
        .map((part) => part.getAttribute('appPart'));
    return { harness, el, shown };
  }

  it('starts with the names of the parts and opens the chosen one', async () => {
    const { harness, el, shown } = await open('/devices');
    const links = () => [...el.querySelectorAll<HTMLAnchorElement>('.choices a')];
    expect(links().map((a) => a.textContent!.trim())).toEqual([
      'Прив’язати новий пристрій',
      'Прив’язані пристрої',
    ]);
    expect(shown()).toEqual([]);
    links()[1].click();
    await harness.fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/devices?part=list');
    expect(shown()).toEqual(['list']);
    expect(links()).toEqual([]);
    expect(document.activeElement).toBe(el.querySelector('h2'));

    await TestBed.inject(Router).navigateByUrl('/devices');
    await harness.fixture.whenStable();
    expect(document.activeElement).toBe(links()[1]);
  });

  it('shows the list for a part that is not on the page', async () => {
    const { el, shown } = await open('/devices?part=old');
    expect(shown()).toEqual([]);
    expect(el.querySelectorAll('.choices a').length).toBe(2);
  });

  it('asks one question after another and lets the form go after the last one', async () => {
    const { harness, el, shown } = await open('/register');
    const page = harness.routeDebugElement!.componentInstance as Questions;
    const step = () => el.querySelector('.step')!.textContent!.trim();
    expect([step(), el.querySelector('h2')!.textContent]).toEqual(['Крок 1 із 2', "Ім'я"]);
    expect(shown()).toEqual(['name']);

    expect(page.parts().next()).toBe(false);
    expect(page.name.touched).toBe(true);
    expect(document.activeElement).toBe(el.querySelector('#name'));

    page.name.setValue('Олена');
    expect(page.parts().last()).toBe(false);
    expect(page.parts().next()).toBe(false);
    await harness.fixture.whenStable();
    expect([step(), shown()]).toEqual(['Крок 2 із 2', ['email']]);
    expect(document.activeElement).toBe(el.querySelector('#email'));
    expect(TestBed.inject(Router).url).toBe('/register?part=email');
    expect(page.parts().last()).toBe(true);

    page.email.setValue('olena@example.com');
    expect(page.parts().next()).toBe(true);
  });

  it('goes back to the question that has lost its answer', async () => {
    const { shown } = await open('/register?part=email');
    expect(shown()).toEqual(['name']);
  });
});
