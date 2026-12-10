import { expect, test } from '@playwright/test';
import { mockAuthenticatedRecipesApi, mockShoppingListApi } from './apiMocks';
import type { MealPlan } from '../src/lib/mealPlans';

for (const width of [320, 390, 1440]) {
  test(`shared library card, explicit edit and return navigation at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockAuthenticatedRecipesApi(page);
    let recipe = { id: '101', name: 'Tomato Basil Pasta', servings: 2, locale: 'en', canManage: true,
      visibility: 'PRIVATE', updatedAt: '2026-12-10T12:00:00Z', timeToPrepare: '20 min', description: 'Rice for a quick dinner.',
      ingredients: [{ name: 'rice', amount: 200, unit: 'g' }], instructions: Array.from({ length: 10 }, (_, i) => `Step ${i + 1}: cook 200 g rice for 20 minutes at 100°C.`), nutrition: { calories: 300 } };
    let saves = 0;
    await page.route('**/api/getRecipe/101', route => route.fulfill({ json: recipe }));
    await page.route('**/api/updateRecipe/101', route => {
      const payload = route.request().postDataJSON();
      expect(payload.updatedAt).toBe(recipe.updatedAt);
      expect(payload.servings).toBe(4);
      expect(payload.ingredients[0].amount).toBe(400);
      expect(payload.instructions[0]).toContain('400 g rice for 20 minutes at 100°C');
      saves++;
      recipe = { ...recipe, ...payload, updatedAt: '2026-12-10T12:01:00Z' };
      return route.fulfill({ json: recipe });
    });
    await page.goto('/Recipes');
    const search = page.getByPlaceholder('Search recipes by name...');
    await search.fill('unfinished search');
    await page.getByRole('link', { name: /Tomato Basil Pasta/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Recipe details', exact: true });
    await expect(dialog.getByRole('heading', { name: recipe.name })).toBeVisible();
    await expect(dialog.locator('details').filter({ hasText: 'Nutrition (estimated)' })).not.toHaveAttribute('open');
    await expect(dialog.getByText('300 kcal')).not.toBeVisible();
    await dialog.getByRole('button', { name: 'Increase servings' }).click({ clickCount: 2 });
    await expect(dialog.getByText('400 g', { exact: true })).toBeVisible();
    expect(saves).toBe(0);
    await expect(dialog.getByRole('button', { name: 'Save serving changes' })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'More', exact: true }).click();
    await dialog.getByRole('button', { name: 'Edit recipe', exact: true }).click();
    await expect(dialog.getByLabel('Quantity 1', { exact: true })).toHaveValue('400');
    await expect(dialog.getByRole('button', { name: 'Save recipe for 4 servings' })).toBeInViewport();
    page.once('dialog', prompt => prompt.dismiss());
    await page.goBack();
    await expect(dialog.getByLabel('Quantity 1', { exact: true })).toHaveValue('400');
    await dialog.getByRole('button', { name: 'Save recipe for 4 servings' }).click();
    await expect.poll(() => saves).toBe(1);
    await expect(dialog.getByRole('heading', { name: recipe.name })).toBeVisible();
    const columns = await dialog.locator('.recipe-details-columns').evaluate(element => getComputedStyle(element).gridTemplateColumns.split(' ').length);
    expect(columns).toBe(width >= 1000 ? 2 : 1);
    await page.screenshot({ path: `/tmp/recipe-details-${width}.png` });
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(search).toHaveValue('unfinished search');
    await expect(page).toHaveURL(/\/Recipes$/);
    await page.goto('/Recipe/101');
    await expect(page.getByRole('dialog', { name: 'Recipe details', exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: recipe.name })).toBeVisible();
  });
}

test('planner portions require saving, editor inherits the draft, and browser Back closes the local card', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockShoppingListApi(page);
  const date = new Date().toLocaleDateString('en-CA');
  let plan: MealPlan = { id: 'shared-plan', version: 1, createdAt: new Date().toISOString(), plan: {
    schemaVersion: 5, status: 'DRAFT', shopping: null,
    settings: { requestId: 'test', startDate: date, dayCount: 1, servings: 2, mealTypes: ['LUNCH'], stores: ['LIDL'], budget: null, locale: 'en', maxMinutes: 45 },
    slots: [{ id: 'meal', date, mealType: 'LUNCH', servings: 2, skipped: false, locked: false, generationId: null, generationStatus: null, generationStartedAt: null,
      recipe: { name: 'Recipe reader rice', description: 'A quick meal', servings: 2, timeToPrepare: '20 min', ingredients: [{ name: 'rice', amount: 200, unit: 'g' }], instructions: ['Cook 200 g rice for 20 minutes at 100°C.'] } }],
  } };
  let saves = 0;
  let archived = false;
  await page.route('**/api/v4/meal-plans/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/workspace')) return route.fulfill({ json: { activePlanId: archived ? 'another-plan' : plan.id, preparingPlanId: null } });
    if (path.endsWith('/generations/latest')) return route.fulfill({ json: null });
    if (path.endsWith('/simple-meal')) {
      const payload = route.request().postDataJSON();
      expect(payload.portions).toBe(4);
      expect(payload.recipe.ingredients[0].amount).toBe(400);
      expect(payload.recipe.instructions[0]).toContain('400 g rice for 20 minutes at 100°C');
      plan = { ...plan, version: 2, plan: { ...plan.plan, slots: [{ ...plan.plan.slots[0], servings: 4, recipe: payload.recipe }] } };
      saves++;
    }
    return route.fulfill({ json: plan });
  });
  await page.route('**/api/v3/meal-plans**', route => route.fulfill({ json: new URL(route.request().url()).pathname.endsWith('/shared-plan') ? plan : [] }));
  await page.goto('/MealPlanner?plan=shared-plan');
  await page.getByRole('button', { name: 'Recipe reader rice', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Recipe reader rice', exact: true });
  await dialog.getByRole('button', { name: 'Increase servings' }).click({ clickCount: 2 });
  expect(saves).toBe(0);
  await expect(dialog.getByRole('button', { name: 'Save serving changes' })).toBeInViewport();
  await dialog.getByRole('button', { name: 'More', exact: true }).click();
  await dialog.getByRole('button', { name: 'Edit recipe', exact: true }).click();
  await expect(dialog.getByLabel('Quantity 1', { exact: true })).toHaveValue('400');
  page.once('dialog', prompt => prompt.dismiss());
  await page.goBack();
  await expect(dialog.getByLabel('Quantity 1', { exact: true })).toHaveValue('400');
  await dialog.getByRole('button', { name: 'Save recipe for 4 servings' }).click();
  await expect.poll(() => saves).toBe(1);
  await expect(dialog.getByRole('heading', { name: 'Recipe reader rice', level: 1 })).toBeVisible();
  await page.goBack();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Recipe reader rice', exact: true })).toBeFocused();
  archived = true;
  await page.reload();
  await page.getByRole('button', { name: 'Recipe reader rice', exact: true }).click();
  await dialog.getByRole('button', { name: 'Increase servings' }).click();
  await expect(dialog.getByText('Preview servings', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Save serving changes' })).toHaveCount(0);
  expect(saves).toBe(1);

});

test('legacy cooking card uses the same reader and saves prepared servings with its recipe', async ({ page }) => {
  await mockShoppingListApi(page);
  const date = new Date().toLocaleDateString('en-CA');
  const recipe = { name: 'Legacy batch rice', description: 'Shared cooking', servings: 2, timeToPrepare: '20 min', ingredients: [{ name: 'rice', amount: 300, unit: 'g' }], instructions: ['Cook 300 g rice for 20 minutes.'] };
  let plan: MealPlan = { id: 'legacy-reader', version: 1, createdAt: new Date().toISOString(), plan: {
    schemaVersion: 4, status: 'DRAFT', shopping: null,
    settings: { requestId: 'legacy', startDate: date, dayCount: 1, servings: 2, mealTypes: ['LUNCH', 'DINNER'], stores: ['LIDL'], budget: null, locale: 'en', maxMinutes: 45 },
    slots: (['LUNCH', 'DINNER'] as const).map((mealType, i) => ({ id: `slot-${i}`, date, mealType, servings: 2, recipe, locked: false, skipped: false, generationId: null, generationStatus: null, generationStartedAt: null })),
    cycle: { exceptions: [], priorityFridgeIds: [], inventoryReview: false, batches: [{ id: 'batch', recipe, cookingDate: date, portions: 4, status: 'PLANNED', allocations: [{ slotId: 'slot-0', portions: 2, status: 'PLANNED' }, { slotId: 'slot-1', portions: 2, status: 'PLANNED' }], inventoryOperationId: null, inventoryReview: false, storage: null }] },
  } };
  let proposed: MealPlan | null = null;
  let applied = 0;
  await page.route('**/api/v3/meal-plans**', route => route.fulfill({ json: new URL(route.request().url()).pathname.endsWith('/legacy-reader') ? plan : [] }));
  await page.route('**/api/v4/meal-plans/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/workspace')) return route.fulfill({ json: { activePlanId: plan.id, preparingPlanId: null } });
    if (path.endsWith('/generations/latest')) return route.fulfill({ json: null });
    if (path.endsWith('/revisions/latest')) return route.fulfill({ json: {} });
    if (path.endsWith('/resources')) return route.fulfill({ json: { readyPortions: [], fridgeItems: [] } });
    if (path.endsWith('/change-previews')) {
      const body = route.request().postDataJSON();
      expect(body.portions).toBe(4);
      expect(body.recipe.servings).toBe(6);
      expect(body.recipe.ingredients[0].amount).toBe(900);
      proposed = { ...plan, version: plan.version + 1, plan: { ...plan.plan, slots: plan.plan.slots.map((slot, i) => ({ ...slot, servings: i ? 2 : 4, recipe: body.recipe })),
        cycle: { ...plan.plan.cycle!, batches: [{ ...plan.plan.cycle!.batches[0], recipe: body.recipe, portions: 6 }] } } };
      return route.fulfill({ json: { id: 'preview', planVersion: plan.version, after: proposed.plan, shoppingBefore: { items: [] }, shoppingAfter: { items: [] }, affectedSlots: ['slot-0', 'slot-1'], unusedProducts: [], expiresAt: new Date(Date.now() + 900000).toISOString() } });
    }
    if (path.endsWith('/apply-change')) { plan = proposed!; applied++; }
    return route.fulfill({ json: plan });
  });
  await page.goto('/MealPlanner?plan=legacy-reader');
  await page.getByRole('button', { name: 'Legacy batch rice', exact: true }).first().click();
  const dialog = page.getByRole('dialog').filter({ has: page.getByRole('heading', { name: 'Legacy batch rice', level: 1 }) });
  await expect(dialog.getByText('600 g', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Mark as cooked', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Increase servings' }).click({ clickCount: 2 });
  await expect(dialog.getByText('900 g', { exact: true })).toBeVisible();
  expect(applied).toBe(0);
  await dialog.getByRole('button', { name: 'Save serving changes' }).click();
  await expect.poll(() => applied).toBe(1);
  await expect(dialog.getByRole('button', { name: 'Mark as cooked', exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'More', exact: true }).click();
  await dialog.getByRole('button', { name: 'Edit recipe', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Edit recipe', exact: true });
  await editor.getByLabel('Recipe name', { exact: true }).fill('Legacy corrected rice');
  await editor.getByRole('button', { name: 'Preview change', exact: true }).click();
  await editor.getByRole('button', { name: 'Apply this change', exact: true }).click();
  await expect.poll(() => applied).toBe(2);
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Legacy corrected rice', level: 1 })).toBeVisible();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Mark as cooked', exact: true })).toBeVisible();

});
