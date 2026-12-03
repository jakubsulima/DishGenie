import { expect, test } from "@playwright/test";
import { mockShoppingListApi } from "./apiMocks";
import type { MealPlan } from "../src/lib/mealPlans";

const localDateInput = (days = 0) => {
  const date = new Date(); date.setDate(date.getDate() + days);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

for (const width of [320, 390, 1440]) {
  test(`compact planner, drafts and keyboard at ${width}px`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 844 });
    await mockShoppingListApi(page);
    const today = localDateInput();
    const name = "Roasted apple and plum salad with buckwheat, walnuts and a very long seasonal dressing name";
    const saved: MealPlan = { id: "fixture-plan", version: 4, createdAt: new Date().toISOString(), plan: {
      schemaVersion: 2, status: "DRAFT", shopping: null,
      settings: { requestId: "fixture-plan", startDate: today, dayCount: 7, servings: 2, mealTypes: ["LUNCH", "DINNER"], stores: ["LIDL"], budget: null, locale: "pl", maxMinutes: 45,
        shopping: { shoppingDate: today, maxStores: 1, loyaltyStores: [], confirmedCouponOffers: [], selectedOffers: [], allowRepeats: false } },
      slots: Array.from({ length: 14 }, (_, index) => ({ id: `slot-${index}`, date: localDateInput(Math.floor(index / 2)), mealType: index % 2 ? "DINNER" : "LUNCH", servings: 2, skipped: false, locked: false,
        recipe: index ? null : { name, description: "A test recipe", timeToPrepare: "30 min", servings: 2, ingredients: [{ name: "Rice", amount: 300, unit: "g" }], instructions: ["Cook the rice."] },
        generationId: null, generationStatus: null, generationStartedAt: null })),
    } };
    let accepted = 0;
    await page.route("**/v2/offers?**", route => route.fulfill({ json: { offers: [], sourceStatus: "MANUAL_REVIEW_ONLY" } }));
    await page.route("**/v2/shopping-preferences", route => route.fulfill({ json: saved.plan.settings }));
    await page.route("**/v3/meal-plans**", async route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/meal-plans")) return route.fulfill({ json: [{ id: saved.id, startDate: today, dayCount: 7, status: "DRAFT", plannedSlots: 1, totalSlots: 14, version: saved.version }] });
      if (path.endsWith("/generations/latest")) return route.fulfill({ json: null });
      if (path.endsWith("/generations")) return route.fulfill({ status: 429, json: { message: "Test allowance exhausted" } });
      if (path.endsWith("/revisions/latest")) return route.fulfill({ json: {} });
      if (path.endsWith("/accept")) accepted++;
      if (path.endsWith("/quote-preview")) return route.fulfill({ json: { planId: saved.id, planVersion: saved.version, shoppingDate: today, budget: null,
        calculatedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 900000).toISOString(),
        baskets: [{ option: "LIDL", stores: ["LIDL"], knownTotal: 42, pricedItems: 4, missingItems: 3, budgetStatus: "INCOMPLETE", items: [] }] } });
      return route.fulfill({ json: saved });
    });
    await page.goto("/MealPlanner");
    const first = page.locator('article[id^="meal-slot-"]').first();
    await expect(first.getByRole("button", { name, exact: true })).toBeVisible();
    // Keep the entire first meal readable without scrolling, including at 320px.
    const firstMeal = (await first.boundingBox())!;
    expect(firstMeal.y + firstMeal.height).toBeLessThan(844);
    expect((await page.getByRole("heading", { level: 1 }).boundingBox())!.height).toBeLessThan(44);
    // Wider system fonts (as on Linux CI) must not squeeze the title onto two lines.
    await page.addStyleTag({ content: ".planner > header { font-family: monospace; }" });
    expect((await page.getByRole("heading", { level: 1 }).boundingBox())!.height).toBeLessThan(44);
    expect(await first.locator("button:visible").allTextContents()).toEqual([`${name}›`, "⋯"]);
    const days = page.getByRole("navigation", { name: "Days of the plan" });
    await expect(days.getByRole("button")).toHaveCount(8); // Seven days plus Today.
    const secondDay = days.getByRole("button").nth(2);
    await secondDay.click();
    await expect(first).not.toBeVisible();
    await expect(page.locator('article[id^="meal-slot-"]:visible')).toHaveCount(2);
    await days.getByRole("button", { name: "Today", exact: true }).click();
    await expect(first).toBeVisible();
    expect(await page.locator('article[id^="meal-slot-"]').nth(1).locator("button:visible").allTextContents()).toEqual(["+ Add meal", "⋯"]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/meal-planner-simplified-${width}.png` });

    const options = first.getByRole("button", { name: "Meal options" });
    await options.focus(); await options.press("Enter");
    await expect(page.getByRole("button", { name: "Skip meal" })).toBeVisible();
    await options.press("Escape"); await expect(options).toBeFocused();
    await first.getByRole("button", { name, exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "Ingredients", exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Swap", exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Generate Shopping List", exact: true })).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close", exact: true }).press("Escape");
    await expect(first.getByRole("button", { name, exact: true })).toBeFocused();

    await options.click(); await page.getByRole("button", { name: "Edit recipe", exact: true }).click();
    await dialog.getByLabel("Recipe name").fill("Unfinished recipe draft");
    // Native modal focus stays inside the panel when tabbing through its controls.
    await dialog.getByRole("button", { name: "Close", exact: true }).focus();
    await dialog.getByRole("button", { name: "Close", exact: true }).press("Shift+Tab");
    expect(await page.evaluate(() => document.querySelector("dialog[open]")?.contains(document.activeElement))).toBe(true);
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    page.once("dialog", dialog => dialog.dismiss());
    await page.getByRole("button", { name: "Go to shopping", exact: true }).click();
    await expect(page).toHaveURL(/\/MealPlanner/);
    await options.click(); await page.getByRole("button", { name: "Edit recipe", exact: true }).click();
    await expect(dialog.getByLabel("Recipe name")).toHaveValue("Unfinished recipe draft");
    await dialog.getByRole("button", { name: "Close", exact: true }).click();

    page.once("dialog", dialog => dialog.dismiss());
    await page.getByRole("button", { name: "Plan options" }).click();
    await page.getByRole("button", { name: "New plan", exact: true }).click();
    await expect(first.getByRole("button", { name, exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Complete the week" }).click();
    await expect(page.getByRole("alert")).toContainText("Generation limit reached");
    await expect(first.getByRole("button", { name, exact: true })).toBeVisible();
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: "Go to shopping", exact: true }).click();
    await expect(page).toHaveURL(/\/ShoppingList/);
    expect(accepted).toBe(0);
    await expect(page.getByRole("button", { name: "Accept plan and create shopping list" })).toBeVisible();
    await page.getByRole("button",{name:"Prices",exact:true}).click();
    await page.getByRole("button",{name:"Compare prices",exact:true}).click();
    await expect(page.getByText(/3 without a price/)).toBeVisible();
    await expect(page.getByText("This is the priced subtotal, not the full shopping cost.", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

for (const width of [360,390,1440]) test(`browsing offers does not carry selection or dates into a new plan at ${width}px`, async ({page}) => {
  await page.setViewportSize({width,height:844});
  await mockShoppingListApi(page);
  const today=localDateInput();
  await page.addInitScript(date=>localStorage.setItem('recipeai-offers-ready',date),localDateInput(5));
  let started: Record<string, unknown> | null=null;
  let refreshes=0;
  await page.route('**/v3/meal-plans**',route=>route.fulfill({json:[]}));
  await page.route('**/v4/shopping-preferences',route=>route.fulfill({json:{settings:null,cyclePreferences:false}}));
  await page.route('**/v4/ready-portions',route=>route.fulfill({json:[]}));
  await page.route('**/v4/shopping-trips',route=>route.fulfill({json:[]}));
  await page.route('**/v2/offers/reload-prices',route=>{refreshes++;return route.fulfill({json:[]});});
  await page.route('**/v2/offers?**',route=>route.fulfill({json:{sourceStatus:'LIVE_LEAFLET_REVIEWED',importSummary:{title:'Current leaflet',pages:97,reviewedCandidates:313,products:1,importSeconds:5.4,paidApiCostUsd:'0.00',excludedReasons:{REGIONAL_AVAILABILITY:7},sourceUrl:'https://www.lidl.pl/c/nasze-gazetki/s10008614'},offers:[{id:'rice',version:0,details:{store:'LIDL',productName:'Rice offer',packageAmount:500,unit:'g',packagePrice:3.99,minimumPackages:2,packageMultiple:2,maximumPackages:6,loyaltyRequired:true,couponRequired:true,validFrom:today,validTo:localDateInput(2),conditions:'Two packages and a specific coupon.',sourceUrl:'https://www.lidl.pl/p/test'}}]}}));
  await page.route('**/v4/meal-plans/start-simple',route=>{started=route.request().postDataJSON();return route.fulfill({status:429,json:{message:'Controlled quota limit'}});});
  await page.goto('/ShoppingList');
  const promotions=page.getByRole('button',{name:'Promotions',exact:true});
  await expect(promotions).toHaveAttribute('aria-expanded','false');
  await expect(page.getByRole('button',{name:'Load offers',exact:true})).toHaveCount(0);
  await expect(page.getByRole('checkbox',{name:'Mark Tomatoes as bought',exact:true})).toBeVisible();
  const actions=page.getByRole('group',{name:'Shopping actions',exact:true});
  const actionsBox=(await actions.boundingBox())!;
  expect(actionsBox.y+actionsBox.height).toBeLessThanOrEqual(844);
  await expect(actions.getByRole('button',{name:'＋ Add',exact:true})).toBeVisible();
  await promotions.click(); await page.getByRole('button',{name:'Load offers',exact:true}).click();
  await expect(page.getByText('Rice offer',{exact:true})).toBeVisible();
  await expect(page.getByText('Coupon',{exact:true})).toBeVisible();
  await page.screenshot({path:`/tmp/planner-promotions-${width}.png`,fullPage:true});
  await expect(page.getByText(/97 pages|313 offers|API cost|Import time|REGIONAL_AVAILABILITY/)).toHaveCount(0);
  expect(await page.evaluate(()=>localStorage.getItem('recipeai-offers-ready'))).toBe(localDateInput(5));
  await promotions.click(); await promotions.click(); expect(refreshes).toBe(1);
  const week=page.getByRole('link',{name:'My week',exact:true}); await expect(week).toHaveAttribute('href','/MealPlanner'); await week.click();
  await expect(page.getByRole('heading', { name: 'Current promotions' })).toBeVisible();
  const choice = page.getByRole('checkbox', { name: /Use offer: Rice offer/ });
  await expect(choice).not.toBeChecked();
  await page.locator('summary').filter({ hasText: /^Plan settings/ }).click();
  await expect(page.getByLabel('Start date', { exact: true })).toHaveValue(today);
  await expect(page.getByLabel('Shopping date', { exact: true })).toHaveValue(today);
  await expect(page.getByLabel('Planning style', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Build meal plan', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Generation limit reached');
  expect(started).toMatchObject({
    planningMode: 'PROMOTIONS_FIRST', startDate: today, stores: ['LIDL'],
    shopping: { shoppingDate: today, maxStores: 1, selectedOffers: [] },
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
