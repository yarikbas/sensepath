import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { passwordLink } from './mailpit';

/**
 * One new user goes through the main flows in the browser, in order: register, confirm the email
 * from the letter, create a dataset, pay for a month with the test payment page, connect a training
 * computer, ask support, delete the account.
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

  test('registers and sets a password through the letter', async ({ page }) => {
    await page.goto('/register');
    await page.getByLabel("Ім'я").fill('Тест E2E');
    await page.getByLabel('Електронна пошта').fill(email);
    await expect(page.getByRole('checkbox', { name: 'Користуюся пристроєм SensePath' })).toBeChecked();
    await page.getByRole('checkbox', { name: 'Допомагаю навчати моделі' }).check();
    await page.getByRole('checkbox', { name: /не є медичним виробом/ }).check();
    await page.getByRole('button', { name: 'Зареєструватися' }).click();
    await expect(page.getByRole('status').filter({ hasText: email })).toBeVisible();

    const { userId, token } = await passwordLink(email);
    await page.goto(`/set-password?userId=${userId}&token=${token}`);
    await page.getByRole('textbox', { name: 'Новий пароль' }).fill('коротко');
    await page.getByRole('button', { name: 'Зберегти й увійти' }).click();
    await expect(page.getByText('велика латинська літера')).toBeVisible();
    await page.getByRole('textbox', { name: 'Новий пароль' }).fill(password);
    await page.getByRole('button', { name: 'Зберегти й увійти' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('link', { name: 'Профіль' })).toBeVisible();
    storage = await page.context().storageState();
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
    await page.getByLabel('Назва вашого датасету').fill('E2E: ключі');
    await page.getByRole('button', { name: 'Створити мій датасет' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('E2E: ключі');
    await expect(page.getByText('готовий до навчання моделі')).toBeVisible();
    await expect(page.locator('ul.photos img').first()).toBeVisible();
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
    await expect(page.locator('table.payments tbody tr').first()).toContainText('Оплачено');
    await keepTokens(page);
  });

  test('chooses to train on the own computer and gets the command for it', async ({ browser }) => {
    const page = await signedIn(browser);
    await page.goto('/settings');
    await page.getByRole('link', { name: 'Де навчати моделі' }).click();
    await page.getByRole('radio', { name: 'на моєму комп’ютері' }).check();
    await expect(page.getByText('Збережено.')).toBeVisible();
    await page.getByLabel('Назва комп’ютера').fill('Ноутбук');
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
    await page.getByLabel('Тема').fill('Пристрій мовчить');
    await page.getByLabel('Що сталося').fill('Після оновлення не говорить.');
    await page.getByRole('button', { name: 'Надіслати' }).click();
    await expect(page).toHaveURL(/\/support\/[0-9a-f-]{36}$/);
    await expect(page.locator('.status')).toHaveText('Чекає на підтримку');
    await expect(page.locator('ol.messages li')).toContainText('Після оновлення не говорить.');
    await page.getByRole('button', { name: 'Закрити звернення' }).click();
    await expect(page.locator('.status')).toHaveText('Закрито');
    await keepTokens(page);
  });

  test('hides training after choosing only the device, and brings it back', async ({ browser }) => {
    const page = await signedIn(browser);
    await page.goto('/profile');
    const training = page.getByRole('navigation').getByRole('link', { name: 'Навчання' });
    const helper = page.getByRole('checkbox', { name: 'Допомагаю навчати моделі' });
    const save = page.getByRole('button', { name: 'Зберегти', exact: true });
    await expect(training).toBeVisible();
    await helper.uncheck();
    await save.click();
    await expect(training).toHaveCount(0);
    await expect(page.getByRole('navigation').getByRole('link', { name: 'Мої речі' })).toBeVisible();
    await helper.check();
    await save.click();
    await expect(training).toBeVisible();
    await keepTokens(page);
  });

  test('deletes the account and cannot sign in any more', async ({ browser }) => {
    const page = await signedIn(browser);
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Видалити акаунт' }).click();
    const accessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(accessibility.violations.map((v) => v.id)).toEqual([]);
    await page.getByLabel('Ваш пароль').fill('не той пароль');
    await page.getByRole('button', { name: 'Так, видалити назавжди' }).click();
    await expect(page.getByText('Неправильний пароль')).toBeVisible();
    await page.getByLabel('Ваш пароль').fill(password);
    await page.getByRole('button', { name: 'Так, видалити назавжди' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Акаунт видалено' })).toBeVisible();

    await page.goto('/login');
    await page.getByLabel('Електронна пошта').fill(email);
    await page.getByLabel('Пароль').fill(password);
    await page.getByRole('button', { name: 'Увійти' }).click();
    await expect(page.getByRole('alert')).toContainText('Неправильна пошта або пароль');
  });
});
