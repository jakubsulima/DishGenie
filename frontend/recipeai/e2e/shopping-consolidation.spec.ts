import { expect, test } from '@playwright/test';
import { mockShoppingListApi } from './apiMocks';
import { checklistPlan, mockSavedChecklist } from './checklistMocks';

for (const width of [320, 390, 1440]) test(`saved shopping list stays on its page at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await mockShoppingListApi(page);
  await mockSavedChecklist(page, checklistPlan());
  let visits = 0;
  page.on('request', request => { if (request.method() === 'POST' && /shopping-trips|\/trips$/.test(request.url())) visits++; });
  await page.goto('/MealPlanner?plan=week');
  await expect(page.getByRole('heading', { name: 'Vegetable rice', exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Rice', exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: /Open shopping list/ }).click();
  await expect(page).toHaveURL(/\/ShoppingList\?plan=week$/);
  await page.getByRole('checkbox', { name: 'Rice', exact: true }).click();
  await expect(page.getByText('Saving change…', { exact: true })).toBeHidden();
  await page.reload();
  await page.locator('summary').filter({ hasText: /Checked items/ }).click();
  await expect(page.getByRole('checkbox', { name: 'Rice', exact: true })).toBeChecked();
  await page.getByRole('button', { name: 'List options', exact: true }).click();
  await page.getByRole('link', { name: 'Back to meal plan', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Vegetable rice', exact: true })).toBeVisible();
  await page.goto('/MealPlanner?plan=week&view=shopping');
  await expect(page).toHaveURL(/\/ShoppingList\?plan=week$/);
  await expect(page.getByRole('button', { name: /Start shopping|Finish shopping|Prices/ })).toHaveCount(0);
  expect(visits).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
