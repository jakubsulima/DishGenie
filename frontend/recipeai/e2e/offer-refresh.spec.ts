import { expect, test } from '@playwright/test';
import { mockShoppingListApi } from './apiMocks';

for (const width of [320, 390, 1440]) test(`refresh promotions without losing choices at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await mockShoppingListApi(page);
  const today = new Date().toLocaleDateString('en-CA');
  const offers = Array.from({ length: 8 }, (_, index) => ({
    id: `offer-${index}`, version: 0, ingredientKey: `ingredient-${index}`,
    details: { store: 'LIDL', category: index ? 'VEGETABLES' : 'MEAT_FISH', productName: index ? `Vegetable ${index}` : 'Chicken',
      packageAmount: 500, unit: 'g', packagePrice: 5, regularPrice: 10, minimumPackages: 1, packageMultiple: 1, maximumPackages: 2,
      loyaltyRequired: !index, couponRequired: !index, validFrom: today, validTo: today, sourceUrl: 'https://www.lidl.pl/p/test',
      conditions: 'Test verified offer', verifiedAt: new Date().toISOString() },
  }));
  const catalogCopies = offers.flatMap(offer => [offer, { ...offer, id: `${offer.id}-copy`, sourceType: 'LIDL_LEAFLET_OCR',
    details: { ...offer.details, sourceUrl: 'https://www.lidl.pl/p/another-source', conditions: 'Gazetka Lidla, str. 53. Test verified offer' } }]);
  let releaseRefresh!: () => void;
  const refreshGate = new Promise<void>(resolve => { releaseRefresh = resolve; });
  let refreshes = 0;
  let polls = 0;
  let planStarts = 0;
  await page.route('**/v3/meal-plans', route => route.fulfill({ json: [] }));
  await page.route('**/v4/meal-plans/workspace', route => route.fulfill({ json: { activePlanId: null, preparingPlanId: null } }));
  await page.route('**/v4/shopping-preferences', route => route.fulfill({ json: { settings: null, cyclePreferences: false } }));
  await page.route('**/v4/meal-plans/start-simple', route => { planStarts++; return route.fulfill({ status: 500 }); });
  await page.route('**/v2/offers/reload-prices', async route => {
    refreshes++;
    await refreshGate;
    return route.fulfill({ json: [{ store: 'LIDL', status: 'LIVE_REFRESHING', offers: 8, fetchedAt: new Date().toISOString() }] });
  });
  await page.route('**/v2/offers?**', route => {
    if (!refreshes) return route.fulfill({ json: { offers: catalogCopies, sourceStatus: 'LIVE_LEAFLET_AUTOMATIC' } });
    if (polls++ === 0) return route.fulfill({ json: { offers: [], sourceStatus: 'LIVE_REFRESHING' } });
    return route.fulfill({ json: { offers: [...catalogCopies, { ...offers[1], id: 'new', ingredientKey: 'broccoli', details: { ...offers[1].details, productName: 'New broccoli' } }], sourceStatus: 'LIVE_LEAFLET_AUTOMATIC' } });
  });
  await page.goto('/MealPlanner?new=1');
  await expect(page.getByText('Available products: 8')).toBeVisible();
  await page.getByLabel('Lidl Plus', { exact: true }).check();
  const choice = page.getByRole('checkbox', { name: /Use offer: Chicken/ });
  await expect(choice).toHaveCount(1);
  await choice.check();
  await page.getByRole('button', { name: 'Show all products (8)' }).click();
  await expect(page.getByRole('checkbox', { name: /Use offer:/ })).toHaveCount(8);
  await page.getByRole('button', { name: 'Refresh promotions', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Refreshing promotions…', exact: true })).toBeDisabled();
  await expect(choice).toBeChecked();
  releaseRefresh();
  await expect(page.getByRole('checkbox', { name: /Use offer: New broccoli/ })).toBeVisible();
  await expect(choice).toBeChecked();
  await expect(page.getByText('Available products: 9')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /Use offer:/ })).toHaveCount(9);
  await expect(page.getByText('Promotions checked. Available selections are kept.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh promotions', exact: true })).toBeEnabled();
  expect(refreshes).toBe(1);
  expect(planStarts).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `/tmp/offer-refresh-${width}.png`, fullPage: true });
});
