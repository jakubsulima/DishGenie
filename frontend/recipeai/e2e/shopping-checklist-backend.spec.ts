import { expect, test } from '@playwright/test';
import type { MealPlan } from '../src/lib/mealPlans';

const backend = process.env.RECIPEAI_CHECKLIST_BACKEND;
test.skip(!backend, 'Run with the isolated ShoppingChecklistBrowserIT backend.');
for (const width of [320, 390, 1440]) test(`saved shopping checklist at ${width}px`, async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width, height: 844 });
  await page.addInitScript(() => { localStorage.setItem('dishGenie.locale', 'pl'); localStorage.setItem('isLoggedIn', 'true'); localStorage.setItem('recipeai.analyticsConsent', 'denied'); });
  const csrf = await (await page.request.get(`${backend}/api/csrf`)).json();
  const token = (await page.context().cookies()).find(cookie => cookie.name === 'XSRF-TOKEN')!.value;
  const login = await page.request.post(`${backend}/api/login`, { headers: { [csrf.headerName]: decodeURIComponent(token) },
    data: { email: `checklist-browser-${width}@example.com`, password: 'Browser-test-only-123!' } });
  expect(login.ok(), await login.text()).toBe(true);
  const workspace = await (await page.request.get(`${backend}/api/v4/meal-plans/workspace`)).json();
  const planId = workspace.activePlanId;
  const readPlan = async (): Promise<MealPlan> => (await page.request.get(`${backend}/api/v4/meal-plans/${planId}`)).json();
  const mutation = async (path: string, data: object) => {
    await page.request.get(`${backend}/api/csrf`);
    const cookie = (await page.context().cookies()).find(entry => entry.name === 'XSRF-TOKEN')!.value;
    const response = await page.request.post(`${backend}/api/${path}`, { headers: { [csrf.headerName]: decodeURIComponent(cookie) }, data });
    expect(response.ok(), await response.text()).toBe(true); return response.json();
  };
  await page.goto('/MealPlanner');
  const create = page.getByRole('button', { name: 'Utwórz listę zakupów', exact: true });
  await expect(create).toBeEnabled();
  await page.screenshot({ path: `/tmp/meal-planner-current-${width}.png`, fullPage: true });
  expect((await readPlan()).plan.shopping).toBeNull();
  await create.click();
  await expect(page.getByRole('heading', { name: 'Lista zakupów', exact: true })).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'ryż', exact: true })).toBeVisible();
  expect((await readPlan()).plan.shopping?.frozen).toBe(true);
  await expect(page.getByRole('button', { name: /Zakończ zakupy|Rozpocznij zakupy|Anuluj zakupy/ })).toHaveCount(0);
  await expect(page.getByText('Promocje', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Edytuj: ryż', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Edytuj produkt' });
  await edit.getByLabel('Ilość (opcjonalnie)').fill('250');
  const edited = page.waitForResponse(response => response.url().includes('/checklist/items') && response.request().method() === 'POST');
  await edit.getByRole('button', { name: 'Zapisz', exact: true }).click();
  const editResponse = await edited;
  expect(editResponse.ok(), await editResponse.text()).toBe(true);
  await expect.poll(async () => (await readPlan()).plan.shopping!.items[0].amount).toBe(250);
  await page.getByRole('button', { name: '＋ Dodaj produkt', exact: true }).click();
  const add = page.getByRole('dialog', { name: 'Dodaj produkt' });
  await add.getByLabel('Nazwa', { exact: true }).fill('Płyn do naczyń');
  const added = page.waitForResponse(response => response.url().includes('/checklist/items') && response.request().method() === 'POST');
  await add.getByRole('button', { name: 'Dodaj', exact: true }).click();
  const addResponse = await added;
  expect(addResponse.ok(), await addResponse.text()).toBe(true);
  await expect.poll(async () => (await readPlan()).plan.shopping!.items.length).toBe(2);

  // The server commits the mark, but its response is lost. Reopening must replay the same command.
  let dropped = false;
  await page.route('**/v4/meal-plans/*/checklist/items', async route => {
    if (!dropped && route.request().postDataJSON().action === 'CHECK') {
      dropped = true; await route.fetch(); await route.abort();
    } else await route.continue();
  });
  await page.getByRole('checkbox', { name: 'ryż', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Brak połączenia');
  await page.reload();
  const done = page.locator('summary').filter({ hasText: /Zaznaczone produkty/ });
  await expect(done).toBeVisible();
  await done.click();
  await expect(page.getByRole('checkbox', { name: 'ryż', exact: true })).toBeChecked();
  await expect(page.getByRole('alert')).toHaveCount(0);

  const before = await readPlan();
  const shopping = before.plan.shopping;
  await mutation(`v4/meal-plans/${planId}/simple-meal`, { version: before.version, requestId: crypto.randomUUID(), action: 'RECIPE',
    slotId: before.plan.slots[0].id, portions: 2, recipe: { ...before.plan.slots[0].recipe!, name: 'Zmieniony ryż', ingredients: [{ name: 'ryż', amount: 900, unit: 'g' }] } });
  await page.reload();
  expect((await readPlan()).plan.shopping).toEqual(shopping);
  await expect(page.getByRole('heading', { name: 'Lista zakupów', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Edytuj: Płyn do naczyń', exact: true })).toBeVisible();
  const trips = await (await page.request.get(`${backend}/api/v4/shopping-trips`)).json();
  expect(trips).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const addButton = page.getByRole('button', { name: '＋ Dodaj produkt', exact: true });
  expect(await addButton.evaluate(element => {
    for (let node: Element | null = element; node; node = node.parentElement) {
      if (getComputedStyle(node).position === 'fixed') return true;
    }
    return false;
  })).toBe(false);
  await page.getByRole('contentinfo').scrollIntoViewIfNeeded();
  const addBox = await addButton.boundingBox();
  const footerBox = await page.getByRole('contentinfo').boundingBox();
  expect(addBox!.y + addBox!.height).toBeLessThanOrEqual(footerBox!.y);
  await page.screenshot({ path: `/tmp/shopping-checklist-${width}.png`, fullPage: true });
  await page.getByRole('button', { name: 'Edytuj: Płyn do naczyń', exact: true }).click();
  await page.getByRole('dialog', { name: 'Edytuj produkt' }).getByRole('button', { name: 'Usuń produkt' }).click();
  await expect.poll(async () => (await readPlan()).plan.shopping!.items.length).toBe(1);
});
