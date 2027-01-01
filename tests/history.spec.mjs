// Deleting a session shows Undo for 8 seconds instead of asking first.
import { test, expect } from '@playwright/test';
import { seed, readRaw, content, tab } from './helpers.mjs';

async function deleteNewest(page) {
  await tab(page, 'history');
  await page.locator('.sess').first().click();
  await page.getByRole('button', { name: 'Delete' }).click();
}

test('a deleted session comes back with Undo, exactly as it was', async ({ page }) => {
  const before = await seed(page);
  await deleteNewest(page);
  await expect(page.locator('#toast')).toContainText('Deleted');
  await expect(page.locator('#ask')).toBeHidden();
  expect(JSON.parse(await readRaw(page)).sessions).toHaveLength(JSON.parse(before).sessions.length - 1);
  await page.locator('#toast').getByRole('button', { name: 'Undo' }).click();
  await expect.poll(async () => content(await readRaw(page))).toEqual(content(before));
  await expect(page.locator('#toast')).toBeHidden();
});

test('after 8 seconds the Undo goes away and the deletion stays', async ({ page }) => {
  await page.clock.install();
  const before = await seed(page);
  await deleteNewest(page);
  await expect(page.locator('#toast')).toBeVisible();
  await page.clock.runFor(8100);
  await expect(page.locator('#toast')).toBeHidden();
  expect(JSON.parse(await readRaw(page)).sessions).toHaveLength(JSON.parse(before).sessions.length - 1);
});
