import { test, expect } from '@playwright/test';

const december = process.env.RECIPEAI_LEAFLET_DECEMBER === '1';
test.use({ timezoneId: 'Europe/Warsaw' });

for (const width of [360, 390, 1440]) test(`imports the complete Lidl leaflet through the application at ${width}px`, async ({ page }) => {
  test.skip(december || !process.env.RECIPEAI_LEAFLET_BACKEND, 'Requires an isolated backend with the reviewed November leaflet.');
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
  await page.getByRole("button",{name:"Promocje",exact:true}).click();
  const reload = page.waitForResponse(r => r.url().includes('/offers/reload-prices'), { timeout: 120_000 });
  await page.getByRole('button', { name: 'Pobierz promocje', exact: true }).click();
  const response = await reload;
  expect(response.ok(), await response.text()).toBe(true);
  expect(['LIVE_REFRESHING', 'LIVE_LEAFLET_REVIEWED']).toContain(
    (await response.json()).find((s: { store: string }) => s.store === 'LIDL').status,
  );
  await expect(page.getByText(/Dostępne produkty z obsługiwaną ceną: 50/)).toBeVisible({timeout:120_000});
  await expect(page.getByText(/odczytano 97 stron|313 ofert|Koszt API|Czas importu/)).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('recipeai-offers-ready'))).toBeNull();
  const date = new Date().toLocaleDateString('en-CA');
  const catalog = await page.request.get(`/api/v2/offers?stores=LIDL&shoppingDate=${date}`);
  expect(catalog.ok(), await catalog.text()).toBe(true);
  const data = await catalog.json();
  expect(data.sourceStatus).toBe('LIVE_LEAFLET_REVIEWED');
  expect(data.offers.some((offer: { ingredientKey: string }) => offer.ingredientKey === 'chicken-mince')).toBe(true);
  expect(data.offers.some((offer: { ingredientKey: string }) => offer.ingredientKey === 'split-peas')).toBe(true);
  const before = data.offers.map((offer: { id: string }) => offer.id).sort();
  await expect(page.getByText('RZEŹNIK Mięso mielone z karkówki', { exact: true })).toBeVisible();
  await expect(page.getByText('KUCHNIA LIDLA Groch łuskany', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `/tmp/lidl-leaflet-app-${width}.png` });
  await page.getByRole('button', { name: 'Pobierz promocje', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Pobierz promocje', exact: true })).toBeEnabled();
  const again = await (await page.request.get(`/api/v2/offers?stores=LIDL&shoppingDate=${date}`)).json();
  expect(again.offers.map((offer: { id: string }) => offer.id).sort()).toEqual(before);
  await page.getByRole('link', { name: 'Mój tydzień', exact: true }).click();
  await expect(page.getByLabel('Data rozpoczęcia', { exact: true })).toHaveValue(date!);
});

test('December Lidl offers reach the planner and change the weight quote after coupon confirmation', async ({ page }) => {
  test.skip(!december, 'Started by LidlLeafletBrowserIT with recorded December cards and an isolated database.');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem('dishGenie.locale', 'pl');
    localStorage.setItem('isLoggedIn', 'true');
  });
  const headers = async () => {
    const csrf = await (await page.request.get('/api/csrf')).json();
    const cookie = (await page.context().cookies()).find(entry => entry.name === 'XSRF-TOKEN');
    expect(cookie).toBeDefined();
    return { [csrf.headerName]: decodeURIComponent(cookie!.value) };
  };
  const signup = await page.request.post('/api/register', {
    headers: await headers(), data: { email: `leaflet-${Date.now()}@example.test`, password: 'Leaflet-local-2026!', acceptedTerms: true, acceptedPrivacy: true },
  });
  expect(signup.ok(), await signup.text()).toBe(true);
  await page.goto('/ShoppingList');
  await page.getByRole('button', { name: 'Promocje', exact: true }).click();
  await page.getByRole('button', { name: 'Pobierz promocje', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Szukaj promocji' });
  await expect(search).toBeVisible({ timeout: 12_000 });
  await search.fill('Schab wieprzowy bez kości');
  await expect(page.getByRole('checkbox', { name: /Wykorzystaj ofertę: RZEŹNIK Schab wieprzowy bez kości/ })).toBeVisible();
  const dateInput = page.getByLabel('Data zakupów', { exact: true });
  const today = await dateInput.inputValue();
  const available = (date: string) => page.request.get(`/api/v2/offers?stores=LIDL&shoppingDate=${date}`).then(response => response.json());
  const catalog = await available(today);
  const pork = catalog.offers.find((offer: { ingredientKey: string; details: { couponRequired: boolean } }) =>
    offer.ingredientKey === 'pork-loin' && offer.details.couponRequired);
  expect(pork.details).toMatchObject({ weighted: true, packageAmount: 1000, packagePrice: 9.99, maximumAmount: 3000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const later = new Date(`${today}T12:00:00Z`);
  later.setUTCDate(later.getUTCDate() + 4);
  const laterDate = later.toISOString().slice(0, 10);
  await dateInput.fill(laterDate);
  await page.getByRole('button', { name: 'Pobierz promocje', exact: true }).click();
  await search.fill('Mleko dla Mikołaja');
  await expect(page.getByRole('checkbox', { name: /Wykorzystaj ofertę: PILOS Mleko dla Mikołaja UHT 3,2%/ })).toBeVisible();
  const laterCatalog = await available(laterDate);
  expect(laterCatalog.offers).not.toContainEqual(expect.objectContaining({
    details: expect.objectContaining({ productName: 'RZEŹNIK Schab wieprzowy bez kości' }),
  }));

  const created = await page.request.post('/api/v4/meal-plans', { headers: await headers(), data: {
    requestId: crypto.randomUUID(), startDate: today, dayCount: 1, servings: 2, mealTypes: ['DINNER'], stores: ['LIDL'],
    locale: 'pl', maxMinutes: 45, planningMode: 'PRACTICAL', budgetMode: 'NONE',
  } });
  expect(created.ok(), await created.text()).toBe(true);
  const plan = await created.json();
  const url = `/api/v4/meal-plans/${plan.id}`;
  const generated = await page.request.post(`${url}/slots/${plan.plan.slots[0].id}/generate`, {
    headers: await headers(), data: { version: plan.version, requestId: crypto.randomUUID() },
  });
  expect(generated.ok(), await generated.text()).toBe(true);
  const { version } = await generated.json();
  const quote = async (confirmedCouponOffers: string[]) => {
    const response = await page.request.post(`${url}/quote-preview`, { headers: await headers(), data: {
      version, shoppingDate: today, loyaltyStores: ['LIDL'], confirmedCouponOffers,
    } });
    expect(response.ok(), await response.text()).toBe(true);
    const result = await response.json();
    return result.baskets[0].items.find((item: { offer?: { ingredientKey: string } }) => item.offer?.ingredientKey === 'pork-loin');
  };
  expect(await quote([])).toMatchObject({ cost: 9.57, purchasedAmount: 600 });
  expect(await quote([pork.id])).toMatchObject({ offer: { id: pork.id }, cost: 5.99, purchasedAmount: 600 });
});
