import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { wordsFromLetter } from './mailpit';

/**
 * One new user goes through the main flows in the browser, in order: register, confirm the device
 * with the three words from the letter, set a password, find the way in the menu, create a dataset,
 * pay for a month with the test payment page, connect a training computer, ask support, delete the
 * account. The words are typed here: a test has no voice, and the site takes them both ways.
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
    await page.getByRole('button', { name: 'Зберегти й увійти' }).click();
    await expect(page.getByText('велика латинська літера')).toBeVisible();
    await page.getByRole('textbox', { name: 'Новий пароль' }).fill(password);
    await page.getByRole('button', { name: 'Зберегти й увійти' }).click();
    await expect(page).toHaveURL(/\/$/);
    await keepTokens(page);
  });

  test('finds the way to every part of the device and switches to helping', async ({ browser }) => {
    const page = await signedIn(browser);
    const menu = page.getByRole('navigation');
    const choices = page.getByRole('main').getByRole('link');
    await page.goto('/');
    // The pages themselves lead on: no menu, and the header keeps the way back and home.
    await expect(menu).toHaveCount(0);

    await choices.filter({ hasText: 'Конфігурація пристрою' }).click();
    await expect(choices).toHaveText(['Моделі ком’юніті', 'Моя модель', 'Голос і керування', 'Мої пристрої', 'Пакети']);
    await choices.filter({ hasText: 'Моя модель' }).click();
    await choices.filter({ hasText: 'Поточні предмети для розпізнавання' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Поточні предмети для розпізнавання');
    await page.getByRole('link', { name: 'Назад: Моя модель' }).click();
    await choices.filter({ hasText: 'Додати предмети для розпізнавання' }).click();
    await expect(choices).toHaveText(['Завантажити власний предмет', 'Вибрати з наданих предметів']);

    await page.getByRole('link', { name: 'Головна', exact: true }).click();
    await choices.filter({ hasText: 'Профіль' }).click();
    await choices.filter({ hasText: 'Режим сайту' }).click();
    await page.getByRole('button', { name: 'Перейти в режим «Помічник»' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Увімкнено режим «Помічник»' })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Навчання моделей' })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'Конфігурація пристрою' })).toHaveCount(0);
    await keepTokens(page);
  });

  test('creates a dataset', async ({ browser }) => {
    const page = await signedIn(browser);
    await page.goto('/datasets/new');
    await page.getByLabel('Назва', { exact: true }).fill('E2E: мої речі');
    await page.getByRole('button', { name: 'Зберегти' }).click();
    await expect(page).toHaveURL(/\/datasets\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('E2E: мої речі');
    await keepTokens(page);
  });

  test('takes one class of the ready-made dataset, ready for training', async ({ browser }) => {
    test.setTimeout(330_000);
    const page = await signedIn(browser);
    // After the first start the service still cleans the photos that came with the release.
    await expect(async () => {
      await page.goto('/datasets/starter');
      await expect(page.locator('.classes li')).toHaveCount(13, { timeout: 3_000 });
    }).toPass({ timeout: 300_000 });
    for (const box of await page.locator('.classes').getByRole('checkbox').all()) {
      await box.uncheck();
    }
    await page.getByRole('checkbox', { name: 'Ключі' }).check();
    await page.getByRole('textbox', { name: 'Назва вашого датасету' }).fill('E2E: ключі');
    await page.getByRole('button', { name: 'Створити мій датасет' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('E2E: ключі');
    await expect(page.getByText('готовий до навчання моделі')).toBeVisible();
    await expect(page.locator('ul.photos img').first()).toBeVisible();
    await keepTokens(page);
  });

  test('downloads the dataset and brings it back with its boxes', async ({ browser }, info) => {
    test.setTimeout(420_000);
    const page = await signedIn(browser);
    await page.goto('/datasets');
    await page.getByRole('link', { name: 'E2E: ключі' }).click();
    const photos = page.locator('ul.photos img');
    await expect(photos.first()).toBeVisible();
    const count = await photos.count();
    const saved = page.waitForEvent('download', { timeout: 120_000 });
    await page.getByRole('button', { name: 'Завантажити архів' }).click();
    const archive = info.outputPath('keys.zip');
    await (await saved).saveAs(archive);

    await page.goto('/datasets/new');
    await page.getByRole('button', { name: 'Вибрати архів' }).click();
    await page.getByRole('button', { name: 'Погоджуюся на обробку фото' }).click();
    await page.locator('app-dataset-import input[type=file]').setInputFiles(archive);
    await expect(page).toHaveURL(/\/datasets\/[0-9a-f-]{36}$/, { timeout: 180_000 });
    await expect(page.getByRole('heading', { level: 1 })).toContainText('E2E: ключі');

    // Labeling can start when every photo is cleaned, and every photo came with its boxes.
    const start = page.getByRole('button', { name: 'Почати розмітку', exact: true });
    await expect(async () => {
      await page.reload();
      await expect(photos).toHaveCount(count, { timeout: 5_000 });
      await start.click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Почати розмітку' }).click();
      await expect(page.locator('.labeling-progress')).toContainText(`Розмічено ${count} з ${count}`, {
        timeout: 20_000,
      });
    }).toPass({ timeout: 120_000 });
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
    await page.getByRole('radio', { name: 'на моєму комп’ютері' }).check();
    await expect(page.getByText('Збережено.')).toBeVisible();
    await page.getByRole('textbox', { name: 'Назва комп’ютера' }).fill('Ноутбук');
    await page.getByRole('button', { name: 'Підключити', exact: true }).click();
    await expect(page.locator('.command code').first()).toContainText('connect.ps1 -Site http');
    await expect(page.locator('.computers li')).toContainText('Не на зв’язку');

    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await keepTokens(page);
  });

  test('asks support and sees the conversation', async ({ browser }) => {
    const page = await signedIn(browser);
    await page.goto('/support');
    await page.getByRole('textbox', { name: 'Тема' }).fill('Пристрій мовчить');
    await page.getByRole('textbox', { name: 'Що сталося' }).fill('Після оновлення не говорить.');
    await page.getByRole('button', { name: 'Надіслати' }).click();
    await expect(page).toHaveURL(/\/support\/[0-9a-f-]{36}$/);
    await expect(page.locator('.status')).toHaveText('Чекає на підтримку');
    await expect(page.locator('ol.messages li')).toContainText('Після оновлення не говорить.');
    await page.getByRole('button', { name: 'Закрити звернення' }).click();
    await expect(page.locator('.status')).toHaveText('Закрито');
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
    await page.getByRole('button', { name: 'Увійти зі звичайним паролем' }).click();
    await page.getByRole('textbox', { name: 'Електронна пошта' }).fill(email);
    await page.keyboard.press('Enter');
    const secret = page.getByLabel('Пароль', { exact: true });
    await expect(secret).toBeFocused();
    await secret.fill(password);
    await page.getByRole('button', { name: 'Увійти', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Неправильна пошта або пароль');
  });
});
