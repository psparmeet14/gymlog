// Storage status and the iPhone Home Screen hint.
import { test, expect } from '@playwright/test';
import { seed, tab } from './helpers.mjs';

test('the backup card says whether storage is protected', async ({ page }) => {
  await seed(page);
  await tab(page, 'plan');
  await expect(page.locator('#storage')).toHaveText(/^Storage: (protected|the browser may clear it)/);
  await expect(page.locator('.hint-box')).toHaveCount(0);
});

test.describe('in Safari on an iPhone', () => {
  test.use({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
  test('the backup card explains how to keep data with the Home Screen', async ({ page }) => {
    await seed(page);
    await tab(page, 'plan');
    await expect(page.locator('.hint-box')).toContainText('add Gymlog to your Home Screen');
    await expect(page.locator('.hint-box')).toContainText('export a backup here first');
  });
});

test('when the browser offers installation, the backup card has an Install button', async ({ page }) => {
  await seed(page);
  await tab(page, 'plan');
  await expect(page.getByRole('button', { name: 'Install app' })).toHaveCount(0);
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true });
    e.prompt = () => { window.__prompted = true; };
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(e);
  });
  await page.getByRole('button', { name: 'Install app' }).click();
  expect(await page.evaluate(() => window.__prompted)).toBe(true);
  await expect(page.getByRole('button', { name: 'Install app' })).toHaveCount(0);
});
