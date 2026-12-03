import {test,expect} from '@playwright/test';
const backend=process.env.RECIPEAI_BROWSER_BACKEND;
test.use({timezoneId:'Europe/Warsaw',trace:'retain-on-failure'});
test.skip(!backend,'Run via BrowserPlannerSmokeIT with isolated users and controlled AI.');
for(const width of [360,390,1440]) test(`week cycle through real API at ${width}px`,async({page})=>{
  test.setTimeout(90000);page.setDefaultTimeout(10000);await page.setViewportSize({width,height:900});
  await page.addInitScript(()=>{localStorage.setItem('dishGenie.locale','en');localStorage.setItem('isLoggedIn','true');});
  const csrf=await(await page.request.get(`${backend}/api/csrf`)).json();const token=(await page.context().cookies()).find(c=>c.name==='XSRF-TOKEN')!.value;
  const login=await page.request.post(`${backend}/api/login`,{headers:{[csrf.headerName]:decodeURIComponent(token)},data:{email:`browser-cycle-${width}@example.com`,password:'Browser-test-only-123!'}});expect(login.ok()).toBe(true);
  // Seed the historical document through the compatible API. New plans use the simplified flow.
  const day = (offset: number) => {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    return date.toLocaleDateString('en-CA', { timeZone: 'Europe/Warsaw' });
  };
  const offset = width === 360 ? ((8 - new Date().getDay()) % 7 || 7) : 0;
  const settings = { requestId: crypto.randomUUID(), startDate: day(offset), dayCount: width === 360 ? 7 : 3, servings: 2,
    mealTypes: ['LUNCH'], stores: ['LIDL'], budget: null, locale: 'pl', maxMinutes: 45, planningMode: 'PRACTICAL', budgetMode: 'NONE',
    shopping: { shoppingDate: day(0), maxStores: 1, loyaltyStores: [], confirmedCouponOffers: [], selectedOffers: [], allowRepeats: false } };
  const exceptions = width === 360
    ? [2, 4, 5, 6, 3].map(index => ({date: day(offset + index), mealType: 'LUNCH', skipped: index !== 3, maxMinutes: index === 3 ? 15 : null}))
    : [{ date: day(2), mealType: 'LUNCH', skipped: true, maxMinutes: null }];
  const startLegacy = async (input: typeof settings, weekExceptions: typeof exceptions) => {
    await page.request.get(`${backend}/api/csrf`);
    const currentToken = (await page.context().cookies()).find(cookie => cookie.name === 'XSRF-TOKEN')!.value;
    const result = await page.request.post(`${backend}/api/v4/meal-plans/start`, {
      headers: { [csrf.headerName]: decodeURIComponent(currentToken) }, data: { settings: input, exceptions: weekExceptions, priorityFridgeIds: [] },
    });
    expect(result.ok(), await result.text()).toBe(true);
    return result.json();
  };
  const created = await startLegacy(settings, exceptions);
  const id = created.view.id;
  const revealMeal = async (index: number) => {
    const slot = created.view.plan.slots[index];
    await page.locator(`[aria-controls="planner-day-${id}-${slot.date}"]`).click();
    return page.locator(`#meal-slot-${slot.id}`);
  };
  await page.goto(`/MealPlanner?plan=${id}`);
  await page.reload();await expect(page.getByText(width===360?'2 people · 3 of 3 meals':'2 people · 2 of 2 meals',{exact:true})).toBeVisible({timeout:30000});
  await expect(page.getByRole('navigation',{name:'Plan views'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Go to shopping',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Meal options',exact:true}).first()).toBeEnabled();
  await page.screenshot({path:`/tmp/week-cycle-clean-${width}.png`,fullPage:true});
  if(width<1440){
    await page.getByRole('button',{name:'Przełącz język na polski',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Jadłospis',exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Przejdź do zakupów',exact:true})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:`/tmp/week-cycle-clean-pl-${width}.png`,fullPage:true});
    await page.getByRole('button',{name:'Switch language to English',exact:true}).click();
  }
  await expect(page.getByRole('button',{name:'Cook for two days',exact:true})).toHaveCount(0);
  const mealMenu=page.getByRole('button',{name:'Meal options',exact:true}).first();await mealMenu.click();await page.getByRole('button',{name:'Servings and planning',exact:true}).click();
  const twoDays=page.getByRole('button',{name:'Cook for two days',exact:true});await twoDays.focus();await twoDays.press('Enter');await page.getByRole('dialog',{name:'Cook for two days'}).press('Escape');await expect(mealMenu).toBeFocused();await mealMenu.click();await twoDays.click();
  const dialog=page.getByRole('dialog',{name:'Cook for two days'});
  await dialog.getByLabel('Replace an occupied meal (shown in preview)').check();
  await dialog.getByLabel('Target meal').selectOption(created.view.plan.slots[1].id);
  await dialog.getByRole('button',{name:'Preview change',exact:true}).click();
  const appliedResponse=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/apply-change'));
  await page.getByRole('dialog',{name:'Change and shopping impact'}).getByRole('button',{name:'Apply change',exact:true}).click();const applied=await appliedResponse;expect(applied.ok(),await applied.text()).toBe(true);
  await expect(page.getByRole('dialog',{name:'Change and shopping impact'})).not.toBeVisible();
  const shopping=await(await page.request.get(`${backend}/api/v4/meal-plans/${id}/shopping-preview`)).json();expect(shopping.items.find((i:{name:string})=>i.name==='ryż').amount).toBe(400);
  // Opening the shopping page is a GET-only preview. The conscious action below creates the visit.
  const visitsBefore=await(await page.request.get(`${backend}/api/v4/shopping-trips`)).json();
  await page.getByRole('button',{name:'Go to shopping',exact:true}).click();await page.locator('summary').filter({hasText:/^Additional products$/}).click();await page.getByRole('checkbox',{name:/Detergent/}).check();
  expect(await(await page.request.get(`${backend}/api/v4/shopping-trips`)).json()).toEqual(visitsBefore);
  if(width===360){await page.getByRole('button',{name:'Prices',exact:true}).click();await page.getByRole('button',{name:'Compare prices',exact:true}).click();await expect(page.getByRole('button',{name:'Use this basket for shopping',exact:true})).toBeEnabled();}
  if(width===360)await page.getByRole('button',{name:'Prices',exact:true}).click();
  await page.getByRole('button',{name:'Start shopping',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Shopping list',exact:true})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await page.getByRole('button',{name:'＋ Add',exact:true}).click();expect((await page.getByRole('textbox',{name:'Additional product',exact:true}).boundingBox())!.width).toBeGreaterThan(150);await page.getByRole('dialog',{name:'Additional product',exact:true}).getByRole('button',{name:'Close',exact:true}).click();await page.screenshot({path:`/tmp/week-cycle-shopping-${width}.png`,fullPage:true});
  if(width<1440){
    await page.getByRole('button',{name:'Przełącz język na polski',exact:true}).click();
    await expect(page.getByRole('button',{name:'Zakończ zakupy',exact:true})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:`/tmp/week-cycle-shopping-pl-${width}.png`,fullPage:true});
    await page.getByRole('button',{name:'Switch language to English',exact:true}).click();
  }
  await page.getByRole('checkbox',{name:/ryż/}).click();await page.getByRole('button',{name:'Finish shopping',exact:true}).click();
  await page.screenshot({path:`/tmp/week-cycle-confirm-${width}.png`,fullPage:true});
  const confirm=page.getByRole('dialog',{name:'Confirm actual purchases'});await expect(confirm.getByLabel('Amount',{exact:true})).toBeHidden();await confirm.getByText('Edit purchase',{exact:true}).click();if(width===360)await expect(confirm.getByRole('spinbutton',{name:'Amount',exact:true})).toHaveValue('500');else await confirm.getByRole('spinbutton',{name:'Amount',exact:true}).fill('500');
  const confirmResponse=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/confirm')&&r.request().method()==='POST');await confirm.getByRole('button',{name:'Confirm purchases',exact:true}).click();const confirmed=await confirmResponse;expect(confirmed.ok(),await confirmed.text()).toBe(true);
  const purchaseRequest=confirmed.request();await page.request.get(`${backend}/api/csrf`);const replayToken=(await page.context().cookies()).find(c=>c.name==='XSRF-TOKEN')?.value;
  const replay=await page.request.post(purchaseRequest.url(),{headers:{[csrf.headerName]:decodeURIComponent(replayToken??'')},data:purchaseRequest.postDataJSON()});expect(replay.ok(),await replay.text()).toBe(true);

  const inventory=async()=>{const r=await page.request.get(`${backend}/api/getFridgeIngredients`);expect(r.ok()).toBe(true);return r.json();};
  // Check actual inventory using the application's existing endpoint.
  const inventoryPath=await page.evaluate(()=>performance.getEntriesByType('resource').map(e=>e.name).find(url=>/getFridge|fridgeIngredients/.test(url)));
  const stock=async()=>{if(!inventoryPath)return inventory();const items=await(await page.request.get(inventoryPath)).json();return items;};
  expect((await stock()).filter((i:{name:string})=>i.name==='ryż').reduce((a:number,i:{amount:number})=>a+i.amount,0)).toBe(700);
  await page.getByRole('button',{name:'Shopping options',exact:true}).click();await page.getByRole('link',{name:'Back to meal plan',exact:true}).click();await page.getByRole('button',{name:'Meal options',exact:true}).first().click();await page.getByRole('button',{name:'Mark as cooked',exact:true}).click();
  const cook=page.getByRole('dialog',{name:'Confirm cooking'});await cook.getByRole('button',{name:'Confirm cooking',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Confirm cooking'})).not.toBeVisible();
  expect((await stock()).filter((i:{name:string})=>i.name==='ryż').reduce((a:number,i:{amount:number})=>a+i.amount,0)).toBe(100);
  const second = await revealMeal(1);
  await second.getByRole('button', { name: 'Meal options', exact: true }).click();
  const eatenResponse = page.waitForResponse(r => new URL(r.url()).pathname.endsWith('/eat'));
  await page.getByRole('button', { name: 'Mark portions eaten', exact: true }).click();
  expect((await eatenResponse).ok()).toBe(true);
  expect((await stock()).filter((i:{name:string})=>i.name==='ryż').reduce((a:number,i:{amount:number})=>a+i.amount,0)).toBe(100);
  const originalTrips=await(await page.request.get(`${backend}/api/v4/shopping-trips`)).json();const original=originalTrips.find((trip:{status:string})=>trip.status==='COMPLETED');
  const third = await revealMeal(width === 360 ? 3 : 2);
  if(width!==360){await third.getByRole('button',{name:'Meal options',exact:true}).click();await page.getByRole('button',{name:'Restore meal',exact:true}).click();await third.getByRole('button',{name:'Add meal',exact:false}).click();}
  await third.getByRole('button',{name:'Meal options',exact:true}).click();
  await expect(third.getByRole('button',{name:'Edit recipe',exact:true})).toBeEnabled({timeout:20000});await third.getByRole('button',{name:'Edit recipe',exact:true}).click();
  const editor=page.getByRole('dialog',{name:'Edit recipe',exact:true});if(width===360){await editor.getByLabel('Ingredient 1',{exact:true}).fill('ryż');await editor.getByLabel('Instructions (one step per line)',{exact:true}).fill('Ugotuj ryż.');}await editor.getByLabel('Quantity 1',{exact:true}).fill('150');const changeResponse=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/change-previews'));
  await editor.getByRole('button',{name:'Preview change',exact:true}).click();const change=await changeResponse;expect(change.ok(),await change.text()).toBe(true);expect((await change.json()).shoppingAfter.items[0].amount).toBe(50);
  await editor.getByRole('button',{name:'Apply this change',exact:true}).click();await expect(editor).not.toBeVisible();
  if(width===360){
    await third.getByRole('button',{name:'Meal options',exact:true}).click();await third.getByRole('button',{name:'Edit recipe',exact:true}).click();const advanced=page.getByRole('dialog',{name:'Edit recipe',exact:true});
    await advanced.getByLabel('Change type').selectOption('SIMPLIFY');
    await expect(advanced.getByText('AI changes use your recipe allowance.')).toBeVisible();
    await advanced.getByRole('button',{name:'Preview change',exact:true}).click();
    await expect(advanced.getByRole('button',{name:'Apply this change',exact:true})).toBeEnabled();
    await advanced.getByLabel('Change type').selectOption('MANUAL');
    await advanced.getByLabel('Quantity 1',{exact:true}).fill('150');const revisionResponse=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/change-previews'));
    await advanced.getByRole('button',{name:'Preview change',exact:true}).click();const revision=await revisionResponse;expect(revision.ok(),await revision.text()).toBe(true);expect((await revision.json()).shoppingAfter.items[0].amount).toBe(50);
    await advanced.getByRole('button',{name:'Apply this change',exact:true}).click();await expect(advanced).not.toBeVisible();
  }
  await page.getByRole('button',{name:'Go to shopping',exact:true}).click();await page.getByRole('button',{name:'Start shopping',exact:true}).click();await expect(page.getByRole('checkbox',{name:/ryż/})).toBeVisible();const riceLine=page.getByRole('article').filter({has:page.getByRole('checkbox',{name:/ryż/})});await riceLine.getByLabel('Product options: ryż',{exact:true}).click();await expect(riceLine.getByText('To buy: 50 g',{exact:true})).toBeVisible();
  const unchanged=await(await page.request.get(`${backend}/api/v4/shopping-trips/${original.id}`)).json();expect(unchanged).toEqual(original);
  await page.getByRole('button',{name:'Shopping options',exact:true}).click();await page.getByRole('link',{name:'Back to meal plan',exact:true}).click();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await page.screenshot({path:`/tmp/week-cycle-${width}.png`,fullPage:true});
  if(width===1440){await page.getByRole('button',{name:'Meal options',exact:true}).first().click();await page.getByRole('button',{name:'Manage portions',exact:true}).click();await page.getByRole('dialog',{name:'Manage portions',exact:true}).getByText('More portion actions',{exact:true}).click();await page.getByRole('button',{name:'Release these portions',exact:true}).click();await page.getByRole('dialog',{name:'Confirm portion change'}).getByRole('button',{name:'Apply change',exact:true}).click();await expect(page.getByRole('dialog',{name:'Confirm portion change'})).not.toBeVisible();}
  await page.getByRole('button',{name:'Plan next week',exact:true}).click();
  await expect(page.getByRole('heading', { name: 'Current promotions' })).toBeVisible();
  await page.locator('summary').filter({ hasText: /^Plan settings/ }).click();
  await expect(page.getByRole('checkbox', { name: 'Dinner', exact: true })).not.toBeChecked();
  if (width === 1440) {
    const nextDate = day(offset + settings.dayCount);
    const next = await startLegacy({ ...settings, requestId: crypto.randomUUID(), startDate: nextDate, dayCount: 1 },
      [{ date: nextDate, mealType: 'LUNCH', skipped: true, maxMinutes: null }]);
    await page.goto(`/MealPlanner?plan=${next.view.id}`);
    await page.getByRole('button',{name:'Meal options',exact:true}).first().click();await page.getByRole('button',{name:/^Use ready portions:/}).click();await page.getByRole('button',{name:'Meal options',exact:true}).first().click();await expect(page.getByRole('button',{name:'Mark portions eaten',exact:true})).toBeEnabled();
    const eaten=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/eat'));await page.getByRole('button',{name:'Mark portions eaten',exact:true}).click();expect((await eaten).ok()).toBe(true);
    expect((await stock()).filter((i:{name:string})=>i.name==='ryż').reduce((a:number,i:{amount:number})=>a+i.amount,0)).toBe(100);
  }

});
