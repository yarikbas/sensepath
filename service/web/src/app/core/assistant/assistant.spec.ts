import { Component, EnvironmentInjector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Route, Router, provideRouter } from '@angular/router';
import uk from '../../../../public/i18n/uk.json';
import { routes } from '../../app.routes';
import { fakeAuth } from '../../../testing/auth';
import { translocoTesting } from '../../../testing/i18n';
import { SITE_MODES } from '../auth/access';
import { Role } from '../auth/auth.models';
import { AuthService } from '../auth/auth.service';
import { Assistant } from './assistant';
import { NextStep } from '../next-step/next-step';
import { PAGES, PAGE_QUESTIONS, PlaceOnSite, QUESTION_PAGES, TOPICS } from './questions';

@Component({ template: '' })
class Blank {}

const texts = uk.assistant;

/** The end of the title key of a route in this mode: with a device "datasets" are "things". */
function titleIn(mode: Role, { title }: Route): string {
  if (typeof title !== 'function') {
    return String(title).replace('pages.', '');
  }
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [{ provide: AuthService, useValue: fakeAuth(mode) }],
  });
  const resolve = title as unknown as () => string;
  return runInInjectionContext(TestBed.inject(EnvironmentInjector), resolve).replace('pages.', '');
}

describe('texts of the assistant', () => {
  it('has a text for every question and a place for every text', () => {
    expect(Object.keys(QUESTION_PAGES).sort()).toEqual(Object.keys(texts.questions).sort());
    expect(Object.keys(TOPICS)).toEqual(Object.keys(texts.topics));
  });

  it('has a hint for every page of the site', () => {
    const titles = SITE_MODES.flatMap((mode) => routes.map((r) => titleIn(mode, r)));
    expect(titles.filter((t) => !(t in texts.hints))).toEqual([]);
    expect(Object.keys(PAGE_QUESTIONS).filter((t) => !titles.includes(t))).toEqual([]);
    const listed = Object.values(PAGE_QUESTIONS).flat();
    expect(listed.filter((id) => !(id in QUESTION_PAGES))).toEqual([]);
  });

  it('sends people only to pages that exist, by their right names', () => {
    for (const [title, { path, modes }] of Object.entries<PlaceOnSite>(PAGES)) {
      const route = routes.find((r) => `/${r.path}` === path)!;
      for (const mode of typeof modes === 'string' ? SITE_MODES : modes) {
        expect(titleIn(mode, route)).toBe(title);
      }
    }
  });
});

describe('Assistant', () => {
  let auth: ReturnType<typeof fakeAuth>;
  const next = { find: vi.fn() };
  let assistant: Assistant;

  beforeEach(async () => {
    auth = fakeAuth('user');
    TestBed.configureTestingModule({
      imports: [translocoTesting()],
      providers: [
        provideRouter([
          { path: 'devices', title: 'pages.devices', component: Blank },
          { path: 'review', title: 'pages.review', component: Blank },
        ]),
        { provide: AuthService, useValue: auth },
        { provide: NextStep, useValue: next },
      ],
    });
    assistant = TestBed.inject(Assistant);
    await TestBed.inject(Router).navigateByUrl('/devices');
  });

  it('answers a spoken question and offers to open the page', () => {
    const answer = assistant.answerAloud('як прив’язати пристрій')!;
    expect(answer).toContain('Отримати код');
    expect(answer).toContain('скажіть «перейти»');
    expect(assistant.takePage()).toEqual({ title: 'Пристрої', path: '/devices' });
    expect(assistant.takePage()).toBeNull();
  });

  it('forgets the page of an older answer', () => {
    assistant.answerAloud('як прив’язати пристрій');
    expect(assistant.answerAloud('чи працює пристрій без інтернету')).not.toContain('перейти');
    expect(assistant.takePage()).toBeNull();
  });

  it('leaves commands and unknown questions to others', () => {
    expect(assistant.answerAloud('мої пристрої')).toBeNull();
    expect(assistant.answerAloud('забула пароль')).toBeNull();
    expect(assistant.answerAloud('яка погода')).toBeNull();
  });

  it('never takes a command for a question', () => {
    const commands = [
      uk.voice.commands,
      uk.dictation.commands,
      uk.dictation.inField,
      uk.settingsVoice.commands,
    ].flatMap((list) => Object.values(list).flat());
    expect(commands.filter((phrase) => assistant.answerAloud(phrase) !== null)).toEqual([]);
  });

  it('guesses what was meant by a phrase nobody else understood', () => {
    expect(assistant.guessAloud('забула пароль').answered).toBe(true);
    expect(assistant.guessAloud('пакет і модель').text).toContain('Можливо, ви хотіли запитати');
    expect(assistant.guessAloud('яка погода')).toEqual({ answered: false, text: '' });
  });

  it('does not offer pages the person cannot open now', () => {
    expect(assistant.question('password').page).toBeNull();
    expect(assistant.question('pairDevice').page?.path).toBe('/devices');
    auth.isAuthenticated.set(false);
    auth.mode.set(null);
    expect(assistant.question('password').page?.path).toBe('/login');
    expect(assistant.question('pairDevice').page).toBeNull();
  });

  it('names the mode for what the current one does not have', () => {
    const training = assistant.question('train');
    expect(training.elsewhere).toBe(true);
    expect(training.answer).toContain('в іншому режимі сайту: Помічник.');
    expect(training.page?.path).toBe('/settings/mode');
    expect(assistant.question('photos').page?.title).toBe('Мої речі');

    auth.mode.set('helper');
    expect(assistant.question('train').page?.path).toBe('/training');
    expect(assistant.question('photos').page?.title).toBe('Датасети');
    expect(assistant.question('personalItem').answer).toContain('Користувач пристрою');
  });

  it('explains the modes', () => {
    for (const [phrase, id] of [
      ['як змінити режим', 'changeMode'],
      ['як перейти в інший режим', 'changeMode'],
      ['як стати помічником', 'becomeHelper'],
      ['як навчити пристрій впізнавати мої ключі', 'personalItem'],
    ]) {
      expect(assistant.find(phrase).answer).toBe(id);
    }
    expect(assistant.question('becomeHelper').page?.path).toBe('/settings/mode');
  });

  it('speaks of the site as it is: no choice that the form does not have', () => {
    expect(JSON.stringify(texts)).not.toContain('Моя особиста річ');
    expect(texts.questions.personalItem.answer).toContain(`«${uk.items.create}»`);
    expect(texts.questions.personalItem.answer).toContain(`«${uk.personal.markReady}»`);
  });

  it('gives the hint of the open page with its questions', async () => {
    expect(assistant.hintAloud()).toContain('Отримайте тут код');
    expect(assistant.hintAloud()).toContain('Як прив’язати пристрій?');
    await TestBed.inject(Router).navigateByUrl('/review');
    expect(assistant.hint()).toContain('Перевірте рамки');
    expect(assistant.pageQuestions()).toEqual([]);
    expect(assistant.hintAloud()).toBe(assistant.hint());
  });

  it('tells the next step', async () => {
    next.find.mockResolvedValue({
      step: 'photos',
      count: 2,
      name: 'Ключі',
      page: 'dataset',
      path: '/datasets/k',
    });
    const step = await assistant.nextStep();
    expect(step.answer).toContain('«Ключі»');
    expect(step.answer).toContain('щонайменше: 2');
    expect(await assistant.nextStepAloud()).toContain('скажіть «перейти»');
    expect(assistant.takePage()?.path).toBe('/datasets/k');
  });
});
