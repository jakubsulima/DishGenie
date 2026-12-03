import { test, expect } from '@playwright/test';

test.skip(!process.env.RECIPEAI_LEAFLET_BACKEND, 'Requires an isolated backend with the real full-leaflet importer enabled.');
test.use({ timezoneId: 'Europe/Warsaw' });

for (const width of [360, 390, 1440]) test(`imports the complete Lidl leaflet through the application at ${width}px`, async ({ page }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width, height: 950 });
  await page.addInitScript(() => {
    localStorage.setItem('dishGenie.locale', 'pl');
    localStorage.setItem('isLoggedIn', 'true');
  });
  const csrf = await (await page.request.get('/api/csrf')).json();
  const cookie = (await page.context().cookies()).find(c => c.name === 'XSRF-TOKEN')!;
  const registered = await page.request.post('/api/register', {
    headers: { [csrf.headerName]: decodeURIComponent(cookie.value) },
    data: { email: `leaflet-${width}-${Date.now()}@example.test`, password: 'Leaflet-local-2026!', acceptedTerms: true, acceptedPrivacy: true },
  });
  expect(registered.ok(), await registered.text()).toBe(true);
  await page.goto('/ShoppingList');
  await page.getByRole('button', { name: 'Promocje', exact: true }).click();
  const date = await page.getByLabel('Data zakupów', { exact: true }).inputValue();
  const reload = page.waitForResponse(r => r.url().includes('/offers/reload-prices'), { timeout: 120_000 });
  await page.getByRole('button', { name: 'Pobierz promocje', exact: true }).click();
  const response = await reload;
  expect(response.ok(), await response.text()).toBe(true);
  const lidl = (await response.json()).find((store: { store: string }) => store.store === 'LIDL');
  expect(['LIVE_LEAFLET_REVIEWED', 'LIVE_LEAFLET_AUTOMATIC']).toContain(lidl?.status);
  const summary = page.getByRole('group', { name: 'Wynik importu gazetki' });
  await expect(summary).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole('alert')).toHaveCount(0);
  const catalog = await page.request.get(`/api/v2/offers?stores=LIDL&shoppingDate=${date}`);
  expect(catalog.ok(), await catalog.text()).toBe(true);
  const data = await catalog.json();
  expect(data.sourceStatus).toBe(lidl.status);
  expect(data.importSummary.pages).toBeGreaterThan(0);
  expect(data.importSummary.products).toBeGreaterThan(0);
  await expect(summary).toContainText(data.importSummary.title);
  await expect(summary.getByRole('link', { name: 'Otwórz gazetkę źródłową' })).toHaveAttribute('href', data.importSummary.sourceUrl);
  await expect(page.getByRole('heading', { name: 'Najciekawsze promocje' })).toBeVisible();
  const before = data.offers.map((offer: { id: string }) => offer.id).sort();
  expect(before.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `/tmp/lidl-leaflet-app-${width}.png` });
  await page.getByRole('button', { name: 'Pobierz promocje', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pobierz promocje', exact: true })).toBeEnabled();
  const again = await (await page.request.get(`/api/v2/offers?stores=LIDL&shoppingDate=${date}`)).json();
  expect(again.offers.map((offer: { id: string }) => offer.id).sort()).toEqual(before);
  await page.getByRole('link', { name: 'Mój tydzień', exact: true }).click();
  await expect(page).toHaveURL(/\/MealPlanner$/);
  expect(await page.evaluate(() => localStorage.getItem('recipeai-offers-ready'))).toBeNull();
});
