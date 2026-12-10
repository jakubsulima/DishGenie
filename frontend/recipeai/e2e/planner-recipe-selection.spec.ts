import { expect, test } from '@playwright/test';
import { mockShoppingListApi } from './apiMocks';
import type { PlanSettings } from '../src/lib/mealPlans';

for (const width of [320, 390, 1440]) test(`saved recipes can be selected together up to meal capacity at ${width}px`, async ({ page }, testInfo) => {
  await page.setViewportSize({ width, height: 844 });
  await mockShoppingListApi(page);
  const recipes = ['Saved rice', 'Saved soup', 'Saved beans'].map((name, index) => ({
    id: index + 1, name, description: `Description of ${name}`, servings: 2, locale: 'en', timeToPrepare: '20 min',
    ingredients: [{ name: 'Rice', amount: 200, unit: 'g' }], instructions: [`Cook ${name} for 20 minutes.`],
  }));
  await page.route('**/v4/meal-plans/workspace', route => route.fulfill({ json: { activePlanId: null, preparingPlanId: null } }));
  await page.route('**/v4/shopping-preferences', route => route.fulfill({ json: { cyclePreferences: false, settings: {
    dayCount: 1, servings: 2, mealTypes: ['LUNCH', 'DINNER'], maxMinutes: 45,
  } } }));
  let libraryRequests = 0;
  await page.route('**/v4/planner-recipes?**', route => {
    libraryRequests++;
    return route.fulfill({ json: { content: recipes, last: true } });
  });
  let submitted: PlanSettings | undefined;
  await page.route('**/v4/meal-plans/start-simple', route => {
    submitted = route.request().postDataJSON();
    return route.fulfill({ status: 429, json: { message: 'Test allowance exhausted' } });
  });
  await page.goto('/MealPlanner?new=1');
  await page.getByRole('button', { name: 'Add saved recipes', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Choose saved recipes', exact: true });
  await expect(picker.getByRole('button', { name: 'Add selected recipes (0)' })).toBeDisabled();
  await picker.getByRole('checkbox', { name: 'Select Saved rice', exact: true }).check();
  const requestsBeforePreview = libraryRequests;
  await picker.getByRole('button', { name: /Saved soup/ }).click();
  const preview = page.getByRole('dialog', { name: 'Saved soup', exact: true });
  await expect(preview.getByText('200 g', { exact: true })).toBeVisible();
  await expect(preview.getByRole('listitem').filter({ hasText: 'Cook Saved soup for 20 minutes.' })).toBeVisible();
  await expect(preview.getByRole('button', { name: 'Select recipe', exact: true })).toBeInViewport();
  if (width === 390) await page.screenshot({ path: testInfo.outputPath('recipe-preview.png') });
  await preview.getByRole('button', { name: 'Close', exact: true }).press('Escape');
  await expect(picker.getByRole('checkbox', { name: 'Select Saved rice', exact: true })).toBeChecked();
  await expect(picker.getByRole('checkbox', { name: 'Select Saved soup', exact: true })).not.toBeChecked();
  await picker.getByRole('checkbox', { name: 'Select Saved soup', exact: true }).check();
  await expect(picker.getByText('Selected: 2 of 2', { exact: true })).toBeVisible();
  await expect(picker.getByRole('checkbox', { name: 'Select Saved beans', exact: true })).toBeDisabled();
  await picker.getByRole('button', { name: /Saved beans/ }).click();
  const blockedPreview = page.getByRole('dialog', { name: 'Saved beans', exact: true });
  await expect(blockedPreview.getByRole('button', { name: 'Select recipe', exact: true })).toBeDisabled();
  await blockedPreview.getByRole('button', { name: /Back to saved recipes/ }).click();
  await expect(picker.getByRole('button', { name: 'Add selected recipes (2)' })).toBeInViewport();
  if (width === 390) await page.screenshot({ path: testInfo.outputPath('recipe-selection.png') });
  expect(libraryRequests).toBe(requestsBeforePreview);
  expect(submitted).toBeUndefined();
  await picker.getByRole('button', { name: 'Add selected recipes (2)' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe('hidden');
  await expect(page.getByRole('button', { name: 'Add saved recipes', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Plan without promotions', exact: true }).click();
  await expect.poll(() => submitted?.savedMeals?.length).toBe(2);
  expect(submitted!.savedMeals).toEqual([
    { date: submitted!.startDate, mealType: 'LUNCH', recipeId: 1, servings: 2 },
    { date: submitted!.startDate, mealType: 'DINNER', recipeId: 2, servings: 2 },
  ]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
