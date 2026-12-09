import { expect, test } from '@playwright/test';
import { mockShoppingListApi } from './apiMocks';
import { checklistPlan, mockSavedChecklist } from './checklistMocks';
import type { PlanSlot } from '../src/lib/mealPlans';

const localDateInput = (days = 0) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

for (const schemaVersion of [2, 5]) for (const width of [320, 390, 1440]) test(`changing planner days keeps the day selector steady at ${width}px (schema ${schemaVersion})`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 });
  await mockShoppingListApi(page);
  const plan = checklistPlan('day-navigation');
  plan.plan.schemaVersion = schemaVersion;
  const firstDay = localDateInput();
  const secondDay = localDateInput(1);
  const template = plan.plan.slots[0];
  plan.plan.settings.dayCount = 2;
  plan.plan.slots = [firstDay, secondDay].flatMap((date, day) => (day === 0 ? ['BREAKFAST', 'LUNCH', 'DINNER'] as const : ['LUNCH'] as const).map((mealType, index): PlanSlot => ({
    ...template, id: `day-${day}-${index}`, date, mealType,
    recipe: { ...template.recipe!, name: `Day ${day + 1} meal ${index + 1}` },
  })));
  await mockSavedChecklist(page, plan);
  await page.goto(`/MealPlanner?plan=${plan.id}`);
  const navigation = page.getByRole('navigation', { name: 'Days of the plan' });
  const dates = navigation.locator('button[aria-controls]');
  await expect(page.getByRole('button', { name: 'Day 1 meal 1', exact: true })).toBeVisible();
  const before = (await navigation.boundingBox())!;
  await dates.nth(1).click();
  await expect(page.getByRole('button', { name: 'Day 2 meal 1', exact: true })).toBeVisible();
  const after = (await navigation.boundingBox())!;
  expect(Math.abs(after.y - before.y)).toBeLessThan(2);
  await expect(dates.nth(1)).toBeFocused();
  await expect(dates.nth(1)).toHaveAttribute('aria-current', 'date');
  await dates.nth(1).click();
  expect(Math.abs((await navigation.boundingBox())!.y - before.y)).toBeLessThan(2);
  await dates.nth(0).click();
  await expect(page.getByRole('button', { name: 'Day 1 meal 1', exact: true })).toBeVisible();
  expect(Math.abs((await navigation.boundingBox())!.y - before.y)).toBeLessThan(2);
  await page.evaluate(() => window.scrollTo(0, 400));
  const pinned = (await navigation.boundingBox())!;
  await dates.nth(1).click();
  await expect(page.getByRole('button', { name: 'Day 2 meal 1', exact: true })).toBeInViewport();
  expect(Math.abs((await navigation.boundingBox())!.y - pinned.y)).toBeLessThan(2);
  const position = await page.evaluate(() => window.scrollY);
  await dates.nth(1).click();
  expect(await page.evaluate(() => window.scrollY)).toBe(position);
  await dates.nth(1).press('Shift+Tab');
  await expect(dates.nth(0)).toBeFocused();
  await dates.nth(0).press('Enter');
  await expect(dates.nth(0)).toHaveAttribute('aria-current', 'date');
  await expect(dates.nth(0)).toBeFocused();
  expect(Math.abs((await navigation.boundingBox())!.y - pinned.y)).toBeLessThan(2);
});
