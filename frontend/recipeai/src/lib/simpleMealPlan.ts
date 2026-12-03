import { apiClient } from './hooks';
import type { MealPlan, PlanRecipe, PlanSettings, PlanSlot } from './mealPlans';
import { applyChange, previewChange, type BatchChange } from './weekCycle';

export const isSimplePlanSchema = (schemaVersion?: number) => schemaVersion === 5;
export const isSimplePlan = (plan: MealPlan) => isSimplePlanSchema(plan.plan.schemaVersion);

export const startSimplePlan = async (settings: PlanSettings) =>
  (await apiClient<{ view: MealPlan }>('v4/meal-plans/start-simple', true, settings)).view;

export const updateSimpleMeal = (plan: MealPlan, change: BatchChange) =>
  apiClient<MealPlan>(`v4/meal-plans/${plan.id}/simple-meal`, true, {
    ...change, version: plan.version, requestId: crypto.randomUUID(),
  });

export const swapSimpleMeal = async (plan: MealPlan, slot: PlanSlot) => {
  const preview = await previewChange(plan, { action: 'RECIPE', slotId: slot.id }, `simple-swap:${plan.id}:${slot.id}:${plan.version}`);
  return applyChange(plan, preview.id);
};

export function scalePlanRecipe(recipe: PlanRecipe, servings: number): PlanRecipe {
  if (recipe.servings === servings) return recipe;
  const ratio = servings / recipe.servings;
  return { ...recipe, servings, ingredients: recipe.ingredients.map(item => ({
    ...item, amount: Math.round(item.amount * ratio * 1000) / 1000,
  })) };
}
