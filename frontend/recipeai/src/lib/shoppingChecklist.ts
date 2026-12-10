import { apiClient } from './hooks';
import { cycleMutation } from './weekCycle';
import type { MealPlan } from './mealPlans';

export type ChecklistItem = NonNullable<MealPlan['plan']['shopping']>['items'][number];
export type ChecklistChange = { action: 'CHECK'; key: string; checked: boolean }
  | { action: 'REMOVE'; key: string }
  | { action: 'ADD'; name: string; amount: number | null; unit: string | null }
  | { action: 'EDIT'; key: string; name: string; amount: number | null; unit: string | null };
export type ChecklistCommand = { requestId: string; version?: number; change: ChecklistChange };
export type MealPlanWorkspace = { activePlanId: string | null; preparingPlanId: string | null };

export const getMealPlanWorkspace = () => apiClient<MealPlanWorkspace>('v4/meal-plans/workspace');
export interface StockChoice { key: string; decision: 'HOME' | 'BUY'; amount?: number; unit?: string }
export interface ChecklistPreview { version: number; inventoryFingerprint: string; items: ChecklistItem[] }
export const previewShoppingChecklist = (plan: MealPlan) => apiClient<ChecklistPreview>(`v4/meal-plans/${plan.id}/checklist/preview`);
export const createShoppingChecklist = (plan: MealPlan, stockChoices: StockChoice[] = [], inventoryFingerprint?: string) => cycleMutation<MealPlan>(
  `checklist-create:${plan.id}`, `v4/meal-plans/${plan.id}/checklist`, { version: plan.version, ...(stockChoices.length ? { stockChoices, inventoryFingerprint } : {}) },
);
export const addChecklistExtras = (plan: MealPlan, items: { name: string; amount: number | null; unit: string | null }[], scope: string) =>
  cycleMutation<MealPlan>(`checklist-extras:${scope}:${plan.id}`, `v4/meal-plans/${plan.id}/checklist/extras`, { version: plan.version, items });
export const sendChecklistCommand = (id: string, command: ChecklistCommand) => apiClient<MealPlan>(
  `v4/meal-plans/${id}/checklist/items`, true, { ...command.change, version: command.version, requestId: command.requestId },
);

export function applyChecklistCommands(plan: MealPlan, commands: ChecklistCommand[]): MealPlan {
  if (!plan.plan.shopping?.frozen) return plan;
  let items = [...plan.plan.shopping.items];
  const checked = new Set(plan.plan.shopping.checkedKeys);
  for (const { requestId, change } of commands) {
    if (change.action === 'CHECK') {
      if (change.checked) checked.add(change.key); else checked.delete(change.key);
    } else if (change.action === 'REMOVE') {
      items = items.filter(item => item.key !== change.key); checked.delete(change.key);
    } else if (change.action === 'ADD') {
      items.push({ key: requestId, name: change.name, amount: change.amount, unit: change.unit ?? '', manual: true,
        usedFromFridge: 0, slotIds: [], needsReview: false });
    } else items = items.map(item => item.key === change.key
      ? { ...item, name: change.name, amount: change.amount, unit: change.unit ?? '', needsReview: false } : item);
  }
  return { ...plan, plan: { ...plan.plan, shopping: { ...plan.plan.shopping, items, checkedKeys: [...checked] } } };
}
