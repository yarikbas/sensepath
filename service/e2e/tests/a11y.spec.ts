import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * The site is for blind users first: public pages must have no serious or critical WCAG 2.1 AA
 * problems that axe can find, on desktop and on a phone.
 */
for (const path of ['/', '/login', '/register', '/confirm', '/set-password']) {
  test(`${path} has no serious accessibility problems`, async ({ page }) => {
    const blocked: string[] = [];
    page.on('console', (m) => m.text().includes('Content Security Policy') && blocked.push(m.text()));
    const check = async () => {
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(blocked).toEqual([]);
      const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      const serious = result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    };
    await page.goto(path);
    // Every guest is first asked about the assistant, on a screen of its own.
    const refuse = page.getByRole('button', { name: 'Продовжити без голосового асистента' });
    await expect(refuse).toBeVisible();
    await check();
    await refuse.click();
    await expect(refuse).toHaveCount(0);
    await check();
  });
}
