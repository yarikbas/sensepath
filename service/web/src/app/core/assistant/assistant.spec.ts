import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import uk from '../../../../public/i18n/uk.json';
import { routes } from '../../app.routes';
import { translocoTesting } from '../../../testing/i18n';
import { fakeAuth } from '../../../testing/auth';
import { AuthService } from '../auth/auth.service';
import { Assistant } from './assistant';
import { NextStep } from '../next-step/next-step';
import { PAGE_QUESTIONS, QUESTION_PAGES, TOPICS } from './questions';

@Component({ template: '' })
class Blank {}

const texts = uk.assistant;

describe('texts of the assistant', () => {
  it('has a text for every question and a place for every text', () => {
    expect(Object.keys(QUESTION_PAGES).sort()).toEqual(Object.keys(texts.questions).sort());
    expect(Object.keys(TOPICS)).toEqual(Object.keys(texts.topics));
  });

  it('has a hint for every page of the site', () => {
    const titles = routes.map(({ title }) => String(title).replace('pages.', ''));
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
          { path: 'device', title: 'pages.device', component: Blank },
          { path: 'statistics', title: 'pages.adminStats', component: Blank },
          { path: 'configurations', title: 'pages.configurations', component: Blank },
        ]),
        { provide: AuthService, useValue: auth },
        { provide: NextStep, useValue: next },
      ],
    });
    assistant = TestBed.inject(Assistant);
    await TestBed.inject(Router).navigateByUrl('/device');
  });

  it('answers a spoken question and offers to open the page', async () => {
    await TestBed.inject(Router).navigateByUrl('/statistics');
    const answer = assistant.answerAloud('як прив’язати пристрій')!;
    expect(answer).toContain('натисніть на ньому центральну кнопку');
    expect(answer).toContain('скажіть «перейти»');
    expect(assistant.takePage()).toEqual({ title: 'Мій пристрій', path: '/device' });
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
    expect(assistant.answerAloud('мій пристрій')).toBeNull();
    expect(assistant.answerAloud('забула пароль')).toBeNull();
    expect(assistant.answerAloud('яка погода')).toBeNull();
  });

  it('never takes a command for a question', () => {
    // An open field takes its own words first, and these two are known as whole phrases before any question.
    const { repeat: _repeat, ...site } = uk.voice.commands;
    const { here: _here, ...page } = uk.dictation.commands;
    const commands = [site, page, uk.settingsVoice.commands].flatMap((list) =>
      Object.values(list).flat(),
    );
    expect(commands.filter((phrase) => assistant.answerAloud(phrase) !== null)).toEqual([]);
  });

  it('guesses what was meant by a phrase nobody else understood', () => {
    expect(assistant.guessAloud('забула пароль').answered).toBe(true);
    expect(assistant.guessAloud('голос і модель').text).toContain('Можливо, ви хотіли запитати');
    expect(assistant.guessAloud('яка погода')).toEqual({ answered: false, text: '' });
  });

  it('does not offer pages the person cannot open now', () => {
    expect(assistant.question('password').page).toBeNull();
    expect(assistant.question('pairDevice').page?.path).toBe('/device');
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
    expect(assistant.question('photos').page?.title).toBe('Мої предмети');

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
    expect(texts.questions.personalItem.answer).toContain(`«${uk.items.mine}»`);
    expect(texts.questions.start.answer).toContain(`«${uk.pages.configurationNew}»`);
    expect(texts.questions.pairDevice.answer).toContain(`«${uk.device.connect}»`);
    expect(texts.questions.lostDevice.answer).toContain(`«${uk.device.disconnect}»`);
    expect(texts.questions.loadConfiguration.answer).toContain(`«${uk.device.load}»`);
    expect(texts.questions.offlineInstall.answer).toContain(`«${uk.device.file}»`);
    expect(texts.questions.deleteDataset.answer).toContain(`«${uk.configuration.things}»`);
  });

  it('gives the hint of the open page with its questions', async () => {
    expect(assistant.hintAloud()).toContain('що зараз на пристрої');
    expect(assistant.hintAloud()).toContain('Як під’єднати пристрій?');
    await TestBed.inject(Router).navigateByUrl('/statistics');
    expect(assistant.hint()).toContain('графіки за днями');
    expect(assistant.pageQuestions()).toEqual([]);
    expect(assistant.hintAloud()).toBe(assistant.hint());
  });

  it('gives the hint of the open part and does not offer the page that is open', async () => {
    await TestBed.inject(Router).navigateByUrl('/device?part=connect');
    expect(assistant.hint()).toContain('центральну кнопку');
    expect(assistant.moreAloud('мій пристрій')).not.toContain('перейти');
    await TestBed.inject(Router).navigateByUrl('/device?part=disconnect');
    expect(assistant.hint()).toContain('від вашого акаунта');
    await TestBed.inject(Router).navigateByUrl('/device?part=unknown');
    expect(assistant.hint()).toContain('що зараз на пристрої');
  });

  it('tells a guest about the pages for guests', async () => {
    auth.isAuthenticated.set(false);
    auth.mode.set(null);
    await TestBed.inject(Router).navigateByUrl('/');
    expect(assistant.options()).toBe('Можна вибрати: Реєстрація, Вхід.');
    expect(assistant.hint()).toContain('зареєструватися');
    expect(assistant.moreAloud('реєстрацію')).toMatch(/^Реєстрація\. Створити акаунт.*«перейти»/);
  });

  it.each([
    ['створення власної моделі', 'модель вчитиметься сама', '/items/new'],
    ['мої конфігурації', 'Які речі шукає пристрій', '/configurations'],
    ['готові моделі', 'Які речі шукає пристрій', '/configurations'],
    ['каталог речей', 'чи вміє пристрій знаходити', '/configurations/catalogue'],
    ['мій пристрій', 'завантажити на нього конфігурацію', '/device'],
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
    ['завантаження моделі на пристрій', 'loadConfiguration'],
    ['встановлення моделі', 'loadConfiguration'],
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
      /^Про «погоду» нічого додати\. .*: Голос і керування/,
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
