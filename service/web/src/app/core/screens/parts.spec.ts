import { Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { translocoTesting } from '../../../testing/i18n';
import { FakeSpeech } from '../../../testing/speech';
import { SPEECH_OUTPUT } from '../voice/speech';
import { Back } from './back';
import { Overview, Part, Parts } from './parts';

@Component({
  imports: [Parts, Part],
  template: `
    <app-parts>
      <section appPart="pair" partTitle="device.connect">new</section>
      <section appPart="list" partTitle="device.load"><h2>mine</h2></section>
    </app-parts>
  `,
})
class Sections {}

@Component({
  imports: [Parts, Part, Overview],
  template: `
    <app-parts [whole]="whole()">
      <p appOverview>two</p>
      <section appPart="pair" partTitle="device.connect">new</section>
      <section appPart="list" partTitle="device.load">mine</section>
    </app-parts>
  `,
})
class Summary {
  readonly whole = signal(false);
}

@Component({
  imports: [Parts, Part],
  template: `
    <app-parts>
      @for (name of names; track name) {
        <section [appPart]="name" [partName]="'Model ' + name" partHint="money"></section>
      }
      <section appPart="text" partTitle="support.text" partAfter="a"><input /></section>
      <section appPart="own" partName="Чому він мовчить?" partAfter="a">Гучність</section>
    </app-parts>
  `,
})
class Many {
  readonly names = ['a', 'b', 'c', 'd', 'e', 'f'];
}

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
      @if (hasTerms()) {
        <div appPart="terms" partTitle="auth.disclaimerTitle">Only words</div>
      }
    </app-parts>
  `,
})
class Questions {
  readonly name = new FormControl('', Validators.required);
  readonly email = new FormControl('', Validators.required);
  readonly hasTerms = signal(false);
  readonly parts = viewChild.required(Parts);
}

describe('Parts', () => {
  async function open(url: string) {
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        { provide: SPEECH_OUTPUT, useValue: new FakeSpeech() },
        provideRouter([
          { path: 'device', component: Sections },
          { path: 'register', component: Questions },
          { path: 'item', component: Summary },
          { path: 'many', component: Many },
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

  it('draws how far the questions have got, only for the eye', async () => {
    const { harness, el } = await open('/register');
    const rail = () => el.querySelector('.step .rail')!;
    const dots = () => [...rail().querySelectorAll('i')].map((dot) => dot.className);
    expect(rail().getAttribute('aria-hidden')).toBe('true');
    expect(dots()).toEqual(['now', '']);
    const page = harness.routeDebugElement!.componentInstance as Questions;
    page.name.setValue('Оля');
    page.parts().next();
    await harness.fixture.whenStable();
    expect(dots()).toEqual(['passed', 'now']);
  });

  it('starts with the names of the parts and opens the chosen one', async () => {
    const { harness, el, shown } = await open('/device');
    const links = () => [...el.querySelectorAll<HTMLAnchorElement>('.choices a')];
    expect(links().map((a) => a.textContent!.trim())).toEqual([
      'Під’єднати пристрій',
      'Завантажити конфігурацію',
    ]);
    expect(shown()).toEqual([]);
    links()[1].click();
    await harness.fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/device?part=list');
    expect(shown()).toEqual(['list']);
    expect(links()).toEqual([]);
    expect(document.activeElement).toBe(el.querySelector('h2'));

    await TestBed.inject(Router).navigateByUrl('/device');
    await harness.fixture.whenStable();
    expect(document.activeElement).toBe(links()[1]);
  });

  it('shows the list for a part that is not on the page', async () => {
    const { el, shown } = await open('/device?part=old');
    expect(shown()).toEqual([]);
    expect(el.querySelectorAll('.choices a').length).toBe(2);
  });

  it('calls a part by a name that is not a text of the site', async () => {
    const { el } = await open('/many?part=own');
    expect(el.querySelector('h2.question')!.textContent!.trim()).toBe('Чому він мовчить?');
  });

  it('asks one question after another and lets the form go after the last one', async () => {
    const { harness, el, shown } = await open('/register');
    const page = harness.routeDebugElement!.componentInstance as Questions;
    const step = () => el.querySelector('.step')!.textContent!.trim();
    expect([step(), el.querySelector('h2')!.textContent!.trim()]).toEqual(['Крок 1 із 2', "Ім'я"]);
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

  it('leads a screen reader to the words of a question without a field', async () => {
    const { harness, el } = await open('/register');
    const page = harness.routeDebugElement!.componentInstance as Questions;
    page.hasTerms.set(true);
    page.name.setValue('Олена');
    page.email.setValue('olena@example.com');
    await harness.fixture.whenStable();
    const title = el.querySelector('h2.question')!;
    expect(title.getAttribute('aria-describedby')).toBeNull();
    page.parts().next();
    page.parts().next();
    await harness.fixture.whenStable();
    expect(document.activeElement).toBe(title);
    expect(el.querySelector(`#${title.getAttribute('aria-describedby')}`)?.textContent).toBe(
      'Only words',
    );
  });

  it('goes back to the question that has lost its answer', async () => {
    const { shown } = await open('/register?part=email');
    expect(shown()).toEqual(['name']);
  });

  it('hides what is above the list with the list, and can show everything at once', async () => {
    const { harness, el, shown } = await open('/item?part=pair');
    const page = harness.routeDebugElement!.componentInstance as Summary;
    expect([el.querySelector('p')!.hidden, shown()]).toEqual([true, ['pair']]);
    await TestBed.inject(Router).navigateByUrl('/item');
    await harness.fixture.whenStable();
    expect([el.querySelector('p')!.hidden, shown()]).toEqual([false, []]);
    page.whole.set(true);
    await harness.fixture.whenStable();
    expect([el.querySelector('p')!.hidden, shown()]).toEqual([false, ['pair', 'list']]);
    expect(el.querySelector('.choices')).toBeNull();
  });

  it('lists five at once, with a sentence about each, and leaves out what follows another', async () => {
    const { harness, el } = await open('/many');
    const names = () => [...el.querySelectorAll('.choices a')].map((a) => a.textContent);
    expect(names()).toEqual(['Model a', 'Model b', 'Model c', 'Model d', 'Model e']);
    expect(el.querySelector('.choices p')?.textContent).toBe('money');
    el.querySelector<HTMLButtonElement>('button.more')!.click();
    await harness.fixture.whenStable();
    expect(names()).toEqual(['Model f']);
  });

  it('asks what follows a part as a question and leads back to that part', async () => {
    const { el } = await open('/many?part=text');
    expect(el.querySelector('h2.question')?.textContent.trim()).toBe('Що сталося?');
    expect(TestBed.inject(Back).way()?.part).toBe('a');
  });
});
