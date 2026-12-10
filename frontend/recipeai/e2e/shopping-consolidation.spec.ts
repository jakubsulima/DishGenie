import { expect, test } from '@playwright/test';
import { mockShoppingListApi } from './apiMocks';
import type { MealPlan } from '../src/lib/mealPlans';
import type { ShoppingTrip } from '../src/lib/weekCycle';

for (const width of [320, 390, 1440]) {
  test(`shopping lives in its own page at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockShoppingListApi(page);
    const today = new Date().toLocaleDateString('en-CA');
    const recipe = { name: 'Vegetable rice', description: '', timeToPrepare: '20 min', servings: 2, ingredients: [{ name: 'Rice', amount: 300, unit: 'g' }], instructions: ['Cook rice.'] };
    const plan: MealPlan = { id: 'week', version: 1, createdAt: new Date().toISOString(), plan: {
      schemaVersion: 4, status: 'DRAFT', shopping: null,
      settings: { requestId: 'week', startDate: today, dayCount: 1, servings: 2, mealTypes: ['LUNCH'], stores: ['LIDL'], budget: null, locale: 'en', maxMinutes: 45 },
      slots: [{ id: 'meal', date: today, mealType: 'LUNCH', servings: 2, locked: false, skipped: false, recipe, generationId: null, generationStatus: null, generationStartedAt: null }],
      cycle: { exceptions: [], priorityFridgeIds: [], inventoryReview: false, batches: [] },
    } };
    let visit: ShoppingTrip | null = null;
    let prepares = 0;
    let dropRiceResponse = true;
    const acknowledged = new Map<string, ShoppingTrip>();
    const riceRequests: unknown[] = [];
    const shopping = { calculatedAt: new Date().toISOString(), checkedKeys: [], items: [{ key: 'rice', name: 'Rice', amount: 300, unit: 'g', usedFromFridge: 0, slotIds: ['meal'], needsReview: false }] };
    await page.route('**/api/v3/meal-plans**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/meal-plans')) return route.fulfill({ json: [{ id: plan.id, version: 1, startDate: today, dayCount: 1, status: 'DRAFT', plannedSlots: 1, totalSlots: 1 }] });
      if (path.endsWith('/generations/latest')) return route.fulfill({ json: null });
      return route.fulfill({ json: plan });
    });
    await page.route('**/api/v4/meal-plans/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/shopping-preview')) return route.fulfill({ json: shopping });
      if (path.endsWith('/resources')) return route.fulfill({ json: { inventoryFingerprint: 'stock', overlappingPlanIds: [], readyPortions: [] } });
      if (path.endsWith('/trips')) {
        prepares++;
        expect(route.request().postDataJSON().manualItemIds).toEqual([42]);
        visit = { id: 'visit', version: 1, planId: 'week', status: 'IN_PROGRESS', createdAt: new Date().toISOString(), trip: { completedAt: null, inventoryOperationId: null, lines: [
          { id: 'rice', source: 'PLAN', manualItemId: null, requirementKey: 'rice', name: 'Rice', needed: 300, fromHome: 0, toBuy: 300, unit: 'g', needsReview: false, slotIds: ['meal'], state: 'NEEDED', purchasedAmount: null, purchasedUnit: null, importToFridge: false, importStatus: null, actualPrice: null, suggestedAmount: 300, department: 'DRY', store: 'LIDL', packages: null },
          { id: 'soap', source: 'MANUAL', manualItemId: 42, requirementKey: null, name: 'Soap', needed: null, fromHome: 0, toBuy: null, unit: null, needsReview: false, slotIds: [], state: 'NEEDED', purchasedAmount: null, purchasedUnit: null, importToFridge: false, importStatus: null, actualPrice: null, suggestedAmount: null, department: 'OTHER', store: null, packages: null },
        ] } };
        const base=visit.trip.lines[0];
        visit.trip.lines.push({...base,id:'oil',name:'Oil',needed:null,toBuy:null,suggestedAmount:null,needsReview:true},{...base,id:'salt',name:'Salt',needed:null,toBuy:null,suggestedAmount:null,needsReview:true});
        return route.fulfill({ json: visit });
      }
      return route.fulfill({ json: plan });
    });
    await page.route('**/api/v4/shopping-trips**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/pending-manual')) return route.fulfill({ json: [{ id: 42, name: 'Soap', amount: null, unit: null }] });
      if (/\/lines\/[^/]+(?:\/stock)?$/.test(path)) {
        const body=route.request().postDataJSON();
        const lineId=path.split('/lines/')[1].split('/')[0];
        if(lineId==='rice')riceRequests.push(body);
        const prior=acknowledged.get(body.requestId);
        if(prior)return route.fulfill({json:prior});
        const line=visit!.trip.lines.find(line=>line.id===lineId)!;
        if(path.endsWith('/stock')) {line.needsReview=false;line.toBuy=body.decision==='HOME'?0:body.amount;line.suggestedAmount=line.toBuy;line.state='NEEDED';}
        else line.state=body.state;
        visit!.version++;
        acknowledged.set(body.requestId,structuredClone(visit!));
        if(lineId==='rice'&&dropRiceResponse){dropRiceResponse=false;return route.abort('failed');}
        return route.fulfill({json:visit});
      }
      if (path.endsWith('/visit')) return route.fulfill({ json: visit });
      return route.fulfill({ json: visit ? [visit] : [] });
    });
    await page.goto('/MealPlanner?plan=week');
    await expect(page.getByRole('button', { name: 'Vegetable rice', exact: true })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Plan views' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Shopping list', exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Go to shopping', exact: true }).click();
    await expect(page).toHaveURL(/\/ShoppingList\?plan=week$/);
    await page.getByRole('button',{name:'List options',exact:true}).click();
    await expect(page.getByRole('combobox', { name: 'List source' })).toHaveValue('week');
    await page.getByRole('dialog',{name:'List options'}).getByRole('button',{name:'Close',exact:true}).click();
    await expect(page.getByRole('region', { name: 'To buy' }).getByText('Rice', { exact: true })).toBeVisible();
    expect(prepares).toBe(0);
    await page.locator('summary').filter({ hasText: /^Additional products$/ }).click();
    await page.getByRole('checkbox', { name: 'Soap', exact: true }).check();
    await page.getByRole('button', { name: 'Start shopping', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Finish shopping', exact: true })).toBeVisible();
    expect(prepares).toBe(1);
    await expect(page.getByText('Oil',{exact:true})).not.toBeVisible();
    await page.getByText('Check at home (2)',{exact:true}).click();
    const review=page.getByRole('region',{name:'Check at home',exact:true});
    await review.getByRole('article').filter({hasText:'Oil'}).getByRole('button',{name:'I have it',exact:true}).click();
    await review.getByRole('article').filter({hasText:'Salt'}).getByRole('button',{name:'Need to buy',exact:true}).click();
    const stockDialog=page.getByRole('dialog',{name:'How much do you need to buy?',exact:true});
    await expect(stockDialog.getByRole('button',{name:'Add to buy',exact:true})).toBeDisabled();
    await stockDialog.getByLabel('Amount',{exact:true}).fill('2');
    await stockDialog.getByRole('button',{name:'Add to buy',exact:true}).click();
    await expect(page.getByRole('checkbox',{name:'Salt · 2 g',exact:true})).toBeVisible();
    await page.getByRole('checkbox', { name: 'Rice · 300 g', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Soap · Quantity optional', exact: true }).click();
    await expect(page.getByText('Offline. Your choices are saved on this phone.',{exact:false})).toBeVisible();
    await expect(page.getByText('In basket (2)',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Retry',exact:true}).click();
    await expect(page.getByRole('button',{name:'Finish shopping',exact:true})).toBeEnabled();
    expect(riceRequests).toHaveLength(2);expect(riceRequests[1]).toEqual(riceRequests[0]);
    await page.reload();
    await page.getByText('In basket (2)',{exact:true}).click();
    await expect(page.getByRole('checkbox', { name: 'Rice · 300 g', exact: true })).toBeChecked();
    await page.getByRole('button',{name:'Shopping options',exact:true}).click();
    await page.getByRole('link', { name: 'Back to meal plan', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Vegetable rice', exact: true })).toBeVisible();
    await page.goto('/MealPlanner?plan=week&view=shopping&trip=visit');
    await expect(page).toHaveURL(/\/ShoppingList\?plan=week&trip=visit$/);
    await page.getByText('In basket (2)',{exact:true}).click();
    await expect(page.getByRole('checkbox', { name: 'Rice · 300 g', exact: true })).toBeChecked();
    await page.getByRole('checkbox',{name:'Salt · 2 g',exact:true}).click();
    await expect(page.getByText('In basket (3)',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Undo',exact:true}).click();
    await expect(page.getByRole('checkbox',{name:'Salt · 2 g',exact:true})).toBeVisible();
    await page.getByRole('button',{name:'＋ Add',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Additional product',exact:true})).toBeVisible();
    await page.getByRole('dialog',{name:'Additional product',exact:true}).getByRole('button',{name:'Close',exact:true}).click();
    expect(prepares).toBe(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/shopping-consolidated-${width}.png`, fullPage: true });
  });
}
