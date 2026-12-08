import { test, expect } from '@playwright/test';
import { mockShoppingListApi } from './apiMocks';
import type { MealPlan, PlanSettings, PlanShopping } from '../src/lib/mealPlans';

for (const width of [320, 390, 1440]) test(`promotions, editable plan and one shopping list at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await mockShoppingListApi(page);
  const today = new Date().toLocaleDateString('en-CA');
  const details = {
    store: 'LIDL', category: 'MEAT_FISH', productName: 'Chicken', packageAmount: 500, unit: 'g',
    packagePrice: 5, regularPrice: 10, minimumPackages: 1, packageMultiple: 1, maximumPackages: 2,
    loyaltyRequired: true, couponRequired: true, validFrom: today, validTo: today, sourceUrl: 'https://www.lidl.pl/p/test',
    conditions: 'Specific coupon required. Max 2 packages.', verifiedAt: new Date().toISOString(),
  };
  const promo = { id: 'chicken', ingredientKey: 'chicken', version: 0, details };
  const regular = { ...promo, id: 'regular', details: { ...details, packagePrice: 10, regularPrice: null, conditions: 'Cena poza promocją podana przez sklep.' } };
  await page.route('**/v2/offers?**', route => route.fulfill({ json: { offers: [promo, regular] } }));
  await page.route('**/v4/shopping-preferences', route => route.fulfill({ json: { settings: null, cyclePreferences: false } }));

  let saved: MealPlan | undefined;
  let startRequests = 0;
  let shoppingVisits = 0;
  const checks: { key: string; checked: boolean; version: number }[] = [];
  let releaseFirstCheck!: () => void;
  const firstCheckGate = new Promise<void>(resolve => { releaseFirstCheck = resolve; });
  const legacySummary = { id: 'old', schemaVersion: 4, startDate: '2025-01-01', dayCount: 1, status: 'DRAFT', plannedSlots: 0, totalSlots: 1, version: 1 };
  await page.route('**/v3/meal-plans', route => route.fulfill({ json: saved ? [
    { ...legacySummary, id: saved.id, schemaVersion: 5, startDate: today, plannedSlots: 1, version: saved.version }, legacySummary,
  ] : [legacySummary] }));
  await page.route('**/v3/meal-plans/*/generations/latest', route => route.fulfill({ json: null }));
  await page.route('**/v3/meal-plans/plan', route => route.fulfill({ json: saved }));
  await page.route('**/v3/meal-plans/old', route => route.fulfill({ json: {
    ...saved, id: 'old', plan: {
      ...saved!.plan, schemaVersion: 4, slots: saved!.plan.slots.map(slot => ({
        ...slot, recipe: slot.recipe && { ...slot.recipe, name: 'Archived meal' },
      })),
    },
  } }));
  await page.route('**/v4/shopping-trips**', route => { shoppingVisits++; return route.fulfill({ json: [] }); });
  const shopping = (checkedKeys: string[] = []): PlanShopping => {
    const amount = saved!.plan.slots[0].recipe!.ingredients[0].amount - 200;
    return {
      calculatedAt: new Date().toISOString(), checkedKeys,
      items: [
        { key: `rice-${amount}`, name: 'Rice', amount, usedFromFridge: 200, unit: 'g', slotIds: ['slot'], needsReview: false },
        { key: 'pepper', name: 'Pepper', amount: null, usedFromFridge: 0, unit: 'g', slotIds: ['slot'], needsReview: true },
        { key: 'oil', name: 'Oil', amount: 0, usedFromFridge: 15, unit: 'ml', slotIds: ['slot'], needsReview: false },
      ],
    };
  };
  await page.route('**/v4/meal-plans/start-simple', route => {
    startRequests++;
    const settings = route.request().postDataJSON() as PlanSettings;
    expect(settings).toMatchObject({
      planningMode: 'PROMOTIONS_FIRST', stores: ['LIDL'], shopping: {
        selectedOffers: ['chicken'], loyaltyStores: ['LIDL'], confirmedCouponOffers: ['chicken'],
      },
    });
    saved = {
      id: 'plan', version: 2, createdAt: new Date().toISOString(), plan: {
        schemaVersion: 5, status: 'DRAFT', shopping: null, settings, slots: [{
          id: 'slot', date: today, mealType: 'LUNCH', servings: 2, locked: false, skipped: false,
          generationId: null, generationStatus: null, generationStartedAt: null,
          recipe: { name: 'Chicken and rice', description: '', timeToPrepare: '20 min', servings: 2,
            ingredients: [{ name: 'Rice', amount: 300, unit: 'g' }], instructions: ['Cook the rice.'] },
        }],
      },
    };
    return route.fulfill({ json: { view: saved, generationId: 'generation' } });
  });
  await page.route('**/v4/meal-plans/plan/simple-meal', route => {
    const { recipe, portions, version } = route.request().postDataJSON();
    expect(version).toBe(saved!.version);
    saved!.plan.slots[0].recipe = recipe;
    saved!.plan.slots[0].servings = portions;
    saved!.plan.shopping = shopping();
    saved!.version++;
    return route.fulfill({ json: saved });
  });
  await page.route('**/v4/meal-plans/plan/shopping-preview', route => route.fulfill({ json: saved?.plan.shopping ?? shopping() }));
  await page.route('**/v4/meal-plans/plan/shopping-list/check', async route => {
    const { key, checked, version } = route.request().postDataJSON();
    checks.push({ key, checked, version });
    expect(version).toBe(saved!.version);
    const checkedKeys = new Set(saved!.plan.shopping?.checkedKeys);
    if (checked) checkedKeys.add(key); else checkedKeys.delete(key);
    saved!.plan.shopping = shopping([...checkedKeys]);
    saved!.version++;
    if (checks.length === 1) {
      await firstCheckGate;
      return route.abort('failed');
    }
    return route.fulfill({ json: saved });
  });
  await page.route('**/v4/meal-plans/plan/quote-preview', route => route.fulfill({ json: { baskets: [], expiresAt: new Date(Date.now() + 60_000).toISOString() } }));

  await page.goto('/MealPlanner');
  await expect(page.getByRole('heading', { name: 'Current promotions' })).toBeVisible();
  const choice = page.getByRole('checkbox', { name: /Use offer: Chicken/ });
  await expect(choice).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: /Use offer:/ })).toHaveCount(1);
  await page.getByRole('button', { name: 'Promotion details', exact: true }).click();
  await expect(page.getByText(details.conditions, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Promotion details', exact: true }).click();
  await page.getByLabel('Lidl Plus', { exact: true }).check();
  await choice.check();
  await expect(page.getByText(/−50%/)).toBeVisible();
  await page.screenshot({ path: `/tmp/simple-plan-offers-${width}.png`, fullPage: true });
  await page.getByRole('button', { name: 'Build meal plan' }).click();
  await expect(page.getByRole('heading', { name: 'Chicken and rice' })).toBeVisible();
  expect(startRequests).toBe(1);
  await expect(page.getByRole('button', { name: 'Meal options' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Mark as cooked' })).toHaveCount(0);
  await page.screenshot({ path: `/tmp/simple-plan-meals-${width}.png`, fullPage: true });
  await page.getByRole('link', { name: 'See what to buy' }).click();
  await expect(page.getByRole('heading', { name: 'Shopping list', exact: true, level: 1 })).toBeVisible();
  await expect(page.getByText('100 g', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Check at home' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start shopping' })).toHaveCount(0);
  await page.getByText('At home (1)', { exact: true }).click();
  await expect(page.getByText('15 ml', { exact: true })).toBeVisible();
  const rice = page.getByRole('checkbox', { name: 'Rice' });
  const pepper = page.getByRole('checkbox', { name: 'Pepper' });
  if (width === 1440) {
    await rice.press('Space');
    await expect(pepper).toBeFocused();
    await pepper.press('Space');
    await expect(page.getByText('Checked items (2)', { exact: true })).toBeFocused();
  } else {
    await rice.click();
    await pepper.click();
  }
  await expect(page.getByText('2 of 2 checked', { exact: true })).toBeVisible();
  await expect(page.getByText('Checked items (2)', { exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Rice' })).toBeHidden();
  releaseFirstCheck();
  await expect(page.getByText('Saving change…', { exact: true })).toBeHidden();
  expect(checks).toEqual([
    { key: 'rice-100', checked: true, version: 2 },
    { key: 'pepper', checked: true, version: 3 },
  ]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Pepper' })).not.toBeChecked();
  await expect(page.getByText('Saving change…', { exact: true })).toBeHidden();
  await page.reload();
  await page.getByText('Checked items (1)', { exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Rice' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Pepper' })).not.toBeChecked();
  await page.getByRole('button', { name: 'List options', exact: true }).click();
  const options = page.getByRole('dialog', { name: 'List options' });
  await expect(options.getByLabel('List source')).toHaveValue('plan');
  await expect(options.getByRole('link', { name: 'Manual list and history' })).toHaveAttribute('href', '/ShoppingList?manual=1');
  await options.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByRole('link', { name: 'Back to meal plan' }).click();

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Edit recipe' });
  await editor.getByRole('spinbutton', { name: 'Servings' }).fill('3');
  await expect(editor.getByRole('spinbutton', { name: 'Quantity 1' })).toHaveValue('450');
  await editor.getByRole('button', { name: 'Save recipe changes' }).click();
  await expect(editor).not.toBeVisible();
  await page.getByRole('link', { name: 'See what to buy' }).click();
  await expect(page.getByText('250 g', { exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Rice' })).not.toBeChecked();
  expect(shoppingVisits).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `/tmp/simple-plan-shopping-${width}.png`, fullPage: true });
  await page.goto('/ShoppingList');
  await expect(page.getByRole('heading', { name: 'Shopping list', exact: true, level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'List options', exact: true }).click();
  await page.getByRole('combobox', { name: 'List source' }).selectOption('old');
  await expect(page).toHaveURL(/\/ShoppingList\?plan=old$/);
  await page.goto('/MealPlanner');
  await page.getByRole('button', { name: 'Saved meal plans' }).click();
  await page.getByRole('dialog', { name: 'Saved meal plans' }).getByRole('button', { name: /^2025-01-01/ }).click();
  await expect(page.getByRole('button', { name: 'Archived meal', exact: true })).toBeVisible();
});

test('a lost start response can be retried after reload without another plan request ID', async ({ page }) => {
  await mockShoppingListApi(page);
  await page.route('**/v2/offers?**', route => route.fulfill({ json: { offers: [] } }));
  await page.route('**/v4/shopping-preferences', route => route.fulfill({ json: { settings: null } }));
  const attempts: PlanSettings[] = [];
  await page.route('**/v4/meal-plans/start-simple', route => {
    attempts.push(route.request().postDataJSON());
    if (attempts.length === 1) return route.abort('failed');
    return route.fulfill({ status: 429, json: { message: 'Test allowance exhausted' } });
  });
  await page.goto('/MealPlanner?new=1');
  await page.getByRole('button', { name: 'Plan without promotions' }).click();
  await expect(page.getByRole('button', { name: 'Continue planning' })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Continue planning' }).click();
  await expect(page.getByRole('alert')).toContainText('Generation limit reached');
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual(attempts[0]);
  expect(attempts[0].planningMode).toBe('PRACTICAL');
});

test('a direct shopping link waits for the full plan before showing the checklist', async ({ page }) => {
  await mockShoppingListApi(page);
  const planId = 'running-plan';
  let generationStatus = 'QUEUED';
  let listRequests = 0;
  await page.route(`**/v3/meal-plans/${planId}`, route => route.fulfill({ json: {
    id: planId, version: generationStatus === 'COMPLETED' ? 3 : 1,
    plan: { schemaVersion: 5, slots: [], settings: { planningMode: 'PRACTICAL' } },
  } }));
  await page.route(`**/v3/meal-plans/${planId}/generations/latest`, route => route.fulfill({ json: {
    id: 'job', planId, status: generationStatus, completed: 0, total: 1, error: null,
  } }));
  await page.route(`**/v4/meal-plans/${planId}/shopping-preview`, route => {
    listRequests++;
    return route.fulfill({ json: {
      checkedKeys: [], items: [{ key: 'rice', name: 'Rice', amount: 300, unit: 'g', needsReview: false }],
    } });
  });

  await page.goto(`/ShoppingList?plan=${planId}`);
  await expect(page.getByRole('status')).toHaveText('Your shopping list will be ready when meal planning finishes.');
  expect(listRequests).toBe(0);
  generationStatus = 'COMPLETED';
  await expect(page.getByRole('checkbox', { name: 'Rice' })).toBeVisible();
  expect(listRequests).toBe(1);
});
