import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ResolveFn, Route, Router, provideRouter } from '@angular/router';
import uk from '../../../../public/i18n/uk.json';
import { routes } from '../../app.routes';
import { translocoTesting } from '../../../testing/i18n';
import { fakeAuth } from '../../../testing/auth';
import { Role } from '../auth/auth.models';
import { AuthService } from '../auth/auth.service';
import { Assistant } from './assistant';
import { NextStep } from '../next-step/next-step';
import { PAGES, PAGE_QUESTIONS, QUESTION_PAGES, TOPICS } from './questions';

@Component({ template: '' })
class Blank {}

const texts = uk.assistant;

/** Some pages are called differently in different modes. */
function titlesOf(route: Route): string[] {
  const { title } = route;
  if (typeof title !== 'function') {
    return [String(title)];
  }
  return (['user', 'helper'] satisfies Role[]).map((mode) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: AuthService, useValue: fakeAuth(mode) }],
    });
    return String(
      TestBed.runInInjectionContext(() =>
        (title as ResolveFn<string>)(undefined as never, undefined as never),
      ),
    );
  });
}

describe('texts of the assistant', () => {
  it('has a text for every question and a place for every text', () => {
    expect(Object.keys(QUESTION_PAGES).sort()).toEqual(Object.keys(texts.questions).sort());
    expect(Object.keys(TOPICS)).toEqual(Object.keys(texts.topics));
  });

  it('has a hint for every page of the site', () => {
    const titles = routes.flatMap(titlesOf).map((t) => t.replace('pages.', ''));
    expect(titles.filter((t) => !(t in texts.hints))).toEqual([]);
    expect(Object.keys(PAGE_QUESTIONS).filter((t) => !titles.includes(t))).toEqual([]);
    const listed = Object.values(PAGE_QUESTIONS).flat();
    expect(listed.filter((id) => !(id in QUESTION_PAGES))).toEqual([]);
  });

  it('sends people only to pages that exist, by their right names', () => {
    for (const [title, path] of Object.entries(PAGES)) {
      const route = routes.find((r) => `/${r.path}` === path);
      expect(route && titlesOf(route)).toContain(`pages.${title}`);
    }
  });
});

describe('Assistant', () => {
  const auth = fakeAuth('user', 'helper');
  const next = { find: vi.fn() };
  let assistant: Assistant;

  beforeEach(async () => {
    auth.isAuthenticated.set(true);
    auth.mode.set('user');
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
    expect(assistant.answerAloud('що таке пакет')).not.toContain('перейти');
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

  it('offers only the pages of the current mode and calls them as the mode does', () => {
    expect(assistant.question('train').page).toBeNull();
    expect(assistant.question('personalItem').page?.title).toBe('Нова річ');
    auth.mode.set('helper');
    expect(assistant.question('train').page?.path).toBe('/training');
    expect(assistant.question('personalItem').page?.title).toBe('Новий датасет');
    expect(assistant.question('pairDevice').page).toBeNull();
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
