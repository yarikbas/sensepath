import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { wordsFromLetter } from './mailpit';

/**
 * One new user goes through the main flows in the browser, in order: register, confirm the device
 * with the three words from the letter, set a password, make a configuration and an own item, look
 * for a device, switch to helping, create datasets, pay for a month with the test payment page,
 * connect a training computer, ask support, delete the account. The words are typed here: a test has
 * no voice, and the site takes them both ways.
 */
test.describe.configure({ mode: 'serial' });

const email = `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
const password = 'E2e-Passw0rd';

test.describe('a new user', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  let storage: Awaited<ReturnType<import('@playwright/test').BrowserContext['storageState']>>;

  // Refresh tokens rotate and a reused one signs the user out everywhere (theft detection),
  // so every test continues from the tokens the previous test ended with.
  const signedIn = async (browser: import('@playwright/test').Browser) =>
    (await browser.newContext({ storageState: storage })).newPage();
  const keepTokens = async (page: import('@playwright/test').Page) => {
    storage = await page.context().storageState();
  };

  test('registers and confirms the device with the words from the letter', async ({ page }) => {
    await page.goto('/');
    // The assistant asks first; whoever refuses gets a silent site, also after a reload of a form.
    await page.getByRole('button', { name: 'Продовжити без голосового асистента' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Чи є у вас акаунт?');
    await page.getByRole('link', { name: 'Ні, зареєструватися' }).click();
    await expect(page).toHaveURL(/\/register/);
    await page.reload();
    const assistant = page.getByRole('button', { name: 'Голосовий асистент' });
    await expect(assistant).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('button', { name: 'Продовжити без голосового асистента' })).toHaveCount(0);
    await expect(page.getByRole('textbox', { name: "Ім'я" })).toBeVisible(); // the way back comes with the page
    // The top line for the keyboard: past it to the page, the way back, the assistant.
    for (const next of [
      page.getByRole('link', { name: 'Перейти до основного вмісту' }),
      page.getByRole('link', { name: 'Назад: Головна сторінка' }),
      assistant,
    ]) {
      await page.keyboard.press('Tab');
      await expect(next).toBeFocused();
    }

    // One question at a time, each answered with Enter.
    await page.getByRole('textbox', { name: "Ім'я" }).fill('Тест E2E');
    await page.keyboard.press('Enter');
    const mail = page.getByRole('textbox', { name: 'Електронна пошта' });
    await expect(mail).toBeFocused();
    await mail.fill(email);
    await page.keyboard.press('Enter');
    await page.getByLabel('Новий пароль', { exact: true }).fill('Initial-Pass1');
    await page.keyboard.press('Enter');
    await expect(page.getByText(/не є медичним виробом/)).toBeVisible();
    await page.getByRole('button', { name: 'Погоджуюся, зареєструвати мене' }).click();
    await expect(page).toHaveURL(/\/confirm$/);
    await expect(page.getByText(email)).toBeVisible();

    const words = page.getByRole('textbox', { name: 'Голосовий пароль, три слова з листа' });
    await words.fill('не ті слова');
    await page.getByRole('button', { name: 'Увійти' }).click();
    await expect(page.getByText('Слова не збіглися')).toBeVisible();
    await words.fill(await wordsFromLetter(email));
    await page.getByRole('button', { name: 'Увійти' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('main').getByRole('link', { name: 'Профіль' })).toBeVisible();
    await keepTokens(page);
  });

  test('sets an ordinary password with the words of a new letter', async ({ browser }) => {
    const page = await signedIn(browser);
    await page.goto('/set-password');
    await expect(page.getByRole('textbox', { name: 'Електронна пошта' })).toHaveValue(email);
    await page.getByRole('button', { name: 'Надіслати голосовий пароль' }).click();
    await page
      .getByRole('textbox', { name: 'Голосовий пароль, три слова з листа' })
      .fill(await wordsFromLetter(email));
    await page.getByRole('button', { name: 'Далі', exact: true }).click();
    await page.getByRole('textbox', { name: 'Новий пароль' }).fill('коротко');
    await page.getByRole('button', { name: 'Зберегти пароль' }).click();
    await expect(page.getByText('велика латинська літера')).toBeVisible();
    await page.getByRole('textbox', { name: 'Новий пароль' }).fill(password);
    await page.getByRole('button', { name: 'Зберегти пароль' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByRole('textbox', { name: 'Електронна пошта' }).fill(email);
    await page.keyboard.press('Enter');
    await page.getByLabel('Пароль', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Надіслати голосовий пароль' }).click();
    await expect(page).toHaveURL(/\/confirm$/);
    await page.getByRole('textbox', { name: 'Голосовий пароль, три слова з листа' }).fill(await wordsFromLetter(email));
    await page.getByRole('button', { name: 'Увійти', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await keepTokens(page);
  });

  test('makes the first configuration and adds an own item', async ({ browser }) => {
    test.setTimeout(180_000);
    const page = await signedIn(browser);
    const choices = page.getByRole('main').locator('.choices').getByRole('link');
    await page.goto('/');
    // The pages themselves lead on: no menu, and the header keeps the way back and home.
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await expect(choices).toHaveText(['Мої конфігурації', 'Мої предмети', 'Мій пристрій', 'Підтримка', 'Профіль']);

    // The next step stands after the list, so it moves nothing in it.
    await expect(page.getByRole('link', { name: 'Створити конфігурацію' })).toHaveAttribute('href', '/configurations/new');
    await choices.first().click();
    await expect(page).toHaveURL(/\/configurations$/);
    await page.getByRole('link', { name: 'Нова конфігурація' }).click();
    const name = page.getByRole('textbox', { name: 'Як назвати конфігурацію' });
    await expect(name).toHaveValue('Моя конфігурація');
    // At 400% zoom on a 1280px display all three controls must still fit.
    const original = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: 640 });
    const header = page.getByRole('banner');
    await expect(header.getByRole('link', { name: 'Головна', exact: true })).toBeVisible();
    await expect(header.locator('button.assistant-switch')).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await page.setViewportSize(original);
    // The model that comes with the release is there a little after the first start.
    const model = page.locator('.models button').first();
    await expect(async () => {
      // From the beginning, not a reload: that would stay at the question about the model.
      await page.goto('/configurations/new');
      await name.fill('Дім');
      await page.keyboard.press('Enter');
      await expect(model).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 120_000 });
    await model.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Дім');
    await page.getByRole('link', { name: 'Переглянути або прибрати речі' }).click();
    const thing = page.locator('.inside button').first();
    const removed = (await thing.getAttribute('aria-label'))!.replace('Прибрати: ', '');
    await thing.click();
    await expect(page.getByRole('status').filter({ hasText: `Прибрано: ${removed}` })).toBeVisible();
    await page.getByRole('button', { name: 'Зберегти', exact: true }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Збережено.' }),
    ).toBeVisible();

    await page.goto('/configurations');
    await page.getByRole('link', { name: 'Дім', exact: true }).click();
    await page.getByRole('link', { name: 'Далі до мого пристрою' }).click();
    await expect(page).toHaveURL(/\/device\?.*part=connect/);
    await page.goto('/items/new');
    await page.getByRole('textbox', { name: 'Як назвати предмет' }).fill('Мої ключі');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: 'Саме моя річ' }).click();
    await expect(page).toHaveURL(/\/items\/[0-9a-f-]{36}$/);
    await page.getByRole('button', { name: 'Так', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Фото 1 з 6: спереду' })).toBeVisible();
    await keepTokens(page);
  });

  test('looks for a device in the network and tunes its voice', async ({ browser }) => {
    const page = await signedIn(browser);
    await page.goto('/device');
    await expect(page.getByText('Пристрій ще не під’єднано')).toBeVisible();
    await page.getByRole('link', { name: 'Під’єднати пристрій' }).click();
    await expect(page.getByText('Шукаю')).toBeVisible();
    await page.goto('/settings?part=volume');
    await page.getByRole('slider', { name: 'Гучність' }).fill('60');
    await page.getByRole('button', { name: 'Зберегти' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Збережено' })).toBeVisible();
    await keepTokens(page);
  });

  test('switches to helping', async ({ browser }) => {
    const page = await signedIn(browser);
    const menu = page.getByRole('navigation');
    const choices = page.getByRole('main').getByRole('link');
    await page.goto('/');
    await choices.filter({ hasText: 'Профіль' }).click();
    await choices.filter({ hasText: 'Режим на сайті' }).click();
    await page.getByRole('button', { name: 'Перейти в режим «Помічник»' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Увімкнено режим «Помічник»' })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Навчання', exact: true })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Мій пристрій' })).toHaveCount(0);
    await keepTokens(page);
  });

  test('creates a dataset of an own thing', async ({ browser }) => {
    const page = await signedIn(browser);
    await page.goto('/datasets/new');
    await page.getByLabel('Назва датасету').fill('E2E: мої речі');
    await page.getByLabel('Назва речі').fill('Парасоля');
    await page.getByRole('button', { name: 'Додати річ' }).click();
    await page.getByRole('button', { name: 'Створити датасет' }).click();
    await expect(page).toHaveURL(/\/datasets\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('E2E: мої речі');
    // Nothing to check before there is a photo.
    await expect(page.getByText('Ще немає фото: Парасоля.')).toBeVisible();
    await expect(page.locator('button.send')).toHaveAttribute('aria-disabled', 'true');
    await keepTokens(page);
  });

  test('takes one thing of the catalogue, ready for training at once', async ({ browser }) => {
    test.setTimeout(330_000);
    const page = await signedIn(browser);
    // After the first start the service still cleans the photos that came with the release.
    await expect(async () => {
      await page.goto('/datasets/new');
      await expect(page.locator('.things li')).toHaveCount(13, { timeout: 3_000 });
    }).toPass({ timeout: 300_000 });
    await page.getByLabel('Назва датасету').fill('E2E: ключі');
    await page.getByRole('checkbox', { name: 'Ключі' }).check();
    await page.getByRole('button', { name: 'Створити датасет' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('E2E: ключі');
    await page.getByRole('button', { name: 'Завершити датасет' }).click();
    await expect(page.getByRole('heading', { name: 'Датасет готовий, навчіть модель' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Навчити модель' })).toBeVisible();
    await keepTokens(page);
  });

  test('downloads the dataset, brings it back and sends it to an annotator', async ({ browser }, info) => {
    test.setTimeout(420_000);
    const page = await signedIn(browser);
    await page.goto('/datasets');
    await page.getByRole('link', { name: 'E2E: ключі' }).click();
    const saved = page.waitForEvent('download', { timeout: 120_000 });
    await page.getByRole('button', { name: 'Завантажити архів' }).click();
    const archive = info.outputPath('keys.zip');
    await (await saved).saveAs(archive);

    await page.goto('/datasets/new');
    await page.getByText('Маю архів із фото й рамками').click();
    // The consent to process photos was given for the own item, so it is not asked for again.
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Вибрати архів' }).click();
    await (await chooser).setFiles(archive);
    await expect(page).toHaveURL(/\/datasets\/[0-9a-f-]{36}$/, { timeout: 180_000 });
    await expect(page.getByRole('heading', { level: 1 })).toContainText('E2E: ключі');

    // The photos can be sent when every one of them is cleaned.
    await expect(async () => {
      await page.reload();
      await page.getByRole('button', { name: 'Надіслати на перевірку' }).click();
      await expect(page.getByRole('heading', { name: 'Розмітник перевіряє ваші фото' })).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 120_000 });
    await expect(page.locator('.next .progress')).toContainText(/Перевірено 0 з [1-9]\d* фото/);
    await keepTokens(page);
  });

  test('asks to become an annotator', async ({ browser }) => {
    const page = await signedIn(browser);
    await page.goto('/settings/mode');
    await page.locator('button.send-request').click();
    await expect(page.locator('button.take-back')).toBeVisible();
    await keepTokens(page);
  });

  test('is on a trial and pays for a month on the test payment page', async ({ browser }) => {
    const page = await signedIn(browser);
    // billing opens the account when the UserRegistered event arrives, a moment after registration.
    await expect(async () => {
      await page.goto('/billing');
      await expect(page.locator('.status')).toContainText('Пробний період', { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await page.locator('button.pay').click();
    await expect(page.getByRole('heading', { name: 'Тестова оплата' })).toBeVisible();
    await page.getByRole('button', { name: 'Оплатити успішно' }).click();
    await expect(page).toHaveURL(/\/billing\?paid=success/);
    await expect(page.getByRole('status').filter({ hasText: 'Оплата пройшла' })).toBeVisible();
    await expect(page.locator('ul.payments li').first()).toContainText('Оплачено');
    await keepTokens(page);
  });

  test('chooses to train on the own computer and gets the command for it', async ({ browser }) => {
    const page = await signedIn(browser);
    await page.goto('/settings/training');
    await page.getByRole('radio', { name: 'Локально' }).check();
    await expect(page.getByText('Збережено.')).toBeVisible();
    await page.getByRole('textbox', { name: 'Назва комп’ютера' }).fill('Ноутбук');
    await page.getByRole('button', { name: 'Під’єднати', exact: true }).click();
    await expect(page.locator('.command code').first()).toContainText('connect.ps1 -Site http');
    await expect(page.locator('.computers li')).toContainText('Не на зв’язку');

    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await keepTokens(page);
  });

  test('asks support and sees the conversation', async ({ browser }) => {
    const page = await signedIn(browser);
    await page.goto('/support');
    await expect(page.getByRole('link', { name: 'Часті питання' })).toHaveCount(0); // a helper sees everything at once
    await page.getByText('Чи працює пристрій без інтернету?').click();
    await expect(page.getByText('Інтернет потрібен лише')).toBeVisible();
    await page.getByRole('textbox', { name: 'Що сталося?' }).fill('Після оновлення не говорить. Що робити?');
    await page.getByRole('button', { name: 'Надіслати' }).click();
    await expect(page).toHaveURL(/\/support\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Після оновлення не говорить');
    await expect(page.locator('.state')).toHaveText('Чекає на відповідь');
    await expect(page.locator('ol.messages li')).toContainText('Що робити?');
    await page.getByRole('textbox', { name: 'Ваша відповідь' }).fill('Уже говорить.');
    await page.getByRole('button', { name: 'Надіслати' }).click();
    await expect(page.locator('ol.messages li')).toHaveCount(2);
    await keepTokens(page);
  });

  test('deletes the account and cannot sign in any more', async ({ browser }) => {
    const page = await signedIn(browser);
    await page.goto('/profile/delete');
    await page.getByRole('button', { name: 'Надіслати слова для підтвердження' }).click();
    const words = page.getByRole('textbox', { name: 'Голосовий пароль, три слова з листа' });
    await expect(words).toBeVisible();
    const accessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(accessibility.violations.map((v) => v.id)).toEqual([]);
    await words.fill('не ті слова');
    await page.getByRole('button', { name: 'Так, видалити назавжди' }).click();
    await expect(page.getByText('Слова не збіглися')).toBeVisible();
    await words.fill(await wordsFromLetter(email));
    await page.getByRole('button', { name: 'Так, видалити назавжди' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Акаунт видалено' })).toBeVisible();

    await page.goto('/login');
    await page.getByRole('button', { name: 'Продовжити без голосового асистента' }).click();
    await page.getByRole('textbox', { name: 'Електронна пошта' }).fill(email);
    await page.keyboard.press('Enter');
    const secret = page.getByLabel('Пароль', { exact: true });
    await expect(secret).toBeFocused();
    await secret.fill(password);
    await page.getByRole('button', { name: 'Надіслати голосовий пароль' }).click();
    await expect(page.getByRole('alert')).toContainText('Неправильна пошта або пароль');
  });
});
