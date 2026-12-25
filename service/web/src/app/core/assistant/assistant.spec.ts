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
import { PAGE_QUESTIONS, QUESTION_PAGES, TOPICS } from './questions';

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
          { path: 'device', title: 'pages.device', component: Blank },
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
    expect(assistant.takePage()).toEqual({ title: 'Мої пристрої', path: '/devices' });
    expect(assistant.takePage()).toBeNull();
  });

  it('tells what to say when the device takes a thing of others for the own one', () => {
    expect(assistant.answerAloud('чому пристрій плутає чужі ключі з моїми')).toContain('це не мої');
    const { answered, text } = assistant.guessAloud('пристрій сплутав чужу річ');
    expect(answered).toBe(true);
    expect(text).toContain('це не мої');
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
    expect(assistant.question('photos').page?.title).toBe('Поточні предмети для розпізнавання');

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
    expect(texts.questions.personalItem.answer).toContain(`«${uk.pages.itemNew}»`);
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

  it('describes a page in full once and then only what can be chosen on it', async () => {
    await TestBed.inject(Router).navigateByUrl('/device');
    const choices =
      'Можна вибрати: Моделі ком’юніті, Моя модель, Голос і керування, Мої пристрої, Пакети.';
    expect(assistant.overview()).toBe(
      `Конфігурація пристрою. Тут усе, що стосується вашого пристрою. ${choices} ` +
        'Скажіть, наприклад, «детальніше про створення власної моделі», і я розповім більше.',
    );
    expect(assistant.overview()).toBe(`Конфігурація пристрою. ${choices}`);
    await TestBed.inject(Router).navigateByUrl('/devices');
    expect(assistant.overview()).toBe(`Мої пристрої. ${assistant.hint()}`);
  });

  it('gives a guest an example that a guest can use', async () => {
    auth.isAuthenticated.set(false);
    auth.mode.set(null);
    await TestBed.inject(Router).navigateByUrl('/');
    expect(assistant.overview()).toMatch(
      /Можна вибрати: Реєстрація, Вхід\. .*«детальніше про реєстрацію»/,
    );
    expect(assistant.moreAloud('реєстрацію')).toMatch(/^Реєстрація\. Створити акаунт.*«перейти»/);
  });

  it.each([
    ['створення власної моделі', 'почати з готової моделі ком’юніті', '/device/model'],
    ['моделі ком’юніті', 'поділилися інші люди', '/device/community'],
    ['мою модель', 'Їх можна переглянути, прибрати', '/device/model'],
    ['мої пристрої', 'Прив’язати пристрій до акаунта', '/devices'],
    ['голос і керування', 'рухи джойстика', '/settings'],
    ['підписку', 'До якої дати діє доступ', '/billing'],
    ['вихід з акаунта', 'Вийти на цьому пристрої', null],
    ['голосовий пароль', 'три звичайні слова', null],
  ])('tells more about "%s"', (said, text, path) => {
    expect(assistant.moreAloud(said)).toContain(text);
    expect(assistant.takePage()?.path ?? null).toBe(path);
  });

  it.each([
    ['видалення фото', 'deleteDataset'],
    ['як скачати датасет', 'exportDataset'],
    ['імпорт датасету', 'importDataset'],
    ['додавання фото', 'photos'],
    ['додавання предмета', 'personalItem'],
    ['навчання моделі', 'train'],
    ['створення датасету', 'createDataset'],
    ['збирання пакета', 'buildPackage'],
    ['встановлення моделі', 'buildPackage'],
    ['встановлення без інтернету', 'offlineInstall'],
    ['роботу без інтернету', 'offline'],
    ['зміну режиму', 'changeMode'],
    ['пароль', 'password'],
    ['зміну пароля', 'password'],
    ['вхід', 'password'],
    ['лист', 'noLetter'],
    ['мікрофон', 'voice'],
    ['знижку', 'discount'],
    ['безпеку', 'safety'],
    ['ціну', 'price'],
    ['закінчення підписки', 'expired'],
    ['загублений пристрій', 'lostDevice'],
    ['втрату пристрою', 'lostDevice'],
    ['розпізнавання', 'recognises'],
    ['розпізнавання грошей', 'notYet'],
    ['читання тексту', 'notYet'],
    ['мову пристрою', 'settings'],
    ['цей сайт', 'whatIs'],
    ['готовий датасет', 'starter'],
  ] as const)('tells more when the subject is only named: "%s"', (said, id) => {
    expect(assistant.moreAloud(said)).toContain(texts.questions[id].answer);
  });

  it('says what can be asked when it knows nothing more', async () => {
    await TestBed.inject(Router).navigateByUrl('/device');
    expect(assistant.moreAloud('погоду')).toMatch(
      /^Про «погоду» нічого додати\. .*: Моделі ком’юніті, Моя модель/,
    );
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
