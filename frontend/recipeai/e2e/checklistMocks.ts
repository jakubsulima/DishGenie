import type { Page } from '@playwright/test';
import type { MealPlan } from '../src/lib/mealPlans';

export function checklistPlan(id = 'week'): MealPlan {
  const today = new Date().toLocaleDateString('en-CA');
  return { id, version: 1, createdAt: new Date().toISOString(), plan: {
    schemaVersion: 5, status: 'DRAFT', settings: { requestId: id, startDate: today, dayCount: 1, servings: 2,
      mealTypes: ['LUNCH'], stores: ['LIDL'], budget: null, locale: 'en', maxMinutes: 45 },
    slots: [{ id: 'meal', date: today, mealType: 'LUNCH', servings: 2, locked: false, skipped: false,
      generationId: null, generationStatus: null, generationStartedAt: null,
      recipe: { name: 'Vegetable rice', description: '', timeToPrepare: '20 min', servings: 2,
        ingredients: [{ name: 'Rice', amount: 300, unit: 'g' }], instructions: ['Cook rice.'] } }],
    shopping: { frozen: true, calculatedAt: new Date().toISOString(), checkedKeys: [], items: [
      { key: 'rice', name: 'Rice', amount: 300, unit: 'g', usedFromFridge: 0, slotIds: ['meal'], needsReview: false },
    ] },
  } };
}

export async function mockSavedChecklist(page: Page, plan: MealPlan) {
  await page.route('**/v4/meal-plans/workspace', route => route.fulfill({ json: { activePlanId: plan.id, preparingPlanId: null } }));
  await page.route('**/v3/meal-plans**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/meal-plans')) return route.fulfill({ json: [{ id: plan.id, version: plan.version,
      schemaVersion: plan.plan.schemaVersion, startDate: plan.plan.settings.startDate, dayCount: 1, status: 'DRAFT', plannedSlots: 1, totalSlots: 1 }] });
    if (path.endsWith('/generations/latest')) return route.fulfill({ json: null });
    return route.fulfill({ json: plan });
  });
  await page.route('**/v4/meal-plans/*/checklist/items', route => {
    const body = route.request().postDataJSON();
    if (body.version !== plan.version) return route.fulfill({ status: 409, json: { message: 'Version changed' } });
    const list = plan.plan.shopping!;
    if (body.action === 'CHECK') list.checkedKeys = body.checked ? [...new Set([...list.checkedKeys, body.key])] : list.checkedKeys.filter(key => key !== body.key);
    if (body.action === 'ADD') list.items.push({ key: body.requestId, name: body.name, amount: body.amount,
      unit: body.unit ?? '', manual: true, usedFromFridge: 0, slotIds: [], needsReview: false });
    if (body.action === 'EDIT') list.items = list.items.map(item => item.key === body.key ? { ...item, name: body.name, amount: body.amount, unit: body.unit ?? '', needsReview: false } : item);
    if (body.action === 'REMOVE') { list.items = list.items.filter(item => item.key !== body.key); list.checkedKeys = list.checkedKeys.filter(key => key !== body.key); }
    plan.version++;
    return route.fulfill({ json: plan });
  });
}
