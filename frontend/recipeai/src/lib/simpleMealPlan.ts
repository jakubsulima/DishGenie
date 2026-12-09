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
  if (!Number.isInteger(servings) || servings < 1 || servings > 100 || !Number.isInteger(recipe.servings) || recipe.servings < 1)
    throw new Error('Servings must be between 1 and 100.');
  const unit = (value: string) => ({ g: [1, 'mass'], kg: [1000, 'mass'], ml: [1, 'volume'], l: [1000, 'volume'], pcs: [1, 'count'], szt: [1, 'count'], 'szt.': [1, 'count'] })[value] as [number, string] | undefined;
  const normalize = (value: string) => value.toLocaleLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/\p{M}/gu, '');
  const instructions = recipe.instructions.map(step => step.replace(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(kg|ml|pcs|szt\.?|g|l)(?!\p{L})/gu, (original, raw: string, rawUnit: string) => {
    const amount = Number(raw.replace(',', '.')), selected = unit(rawUnit);
    if (!selected || !recipe.ingredients.some(item => { const source = unit(item.unit);
      return source && source[1] === selected[1] && Math.abs(source[0] * item.amount - selected[0] * amount) < 1e-8;
    })) return original;
    const number = String(Number((amount * ratio).toPrecision(12)));
    return `${raw.includes(',') ? number.replace('.', ',') : number} ${rawUnit}`;
  }).replace(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s+(\p{L}+)/gu, (original, raw: string, word: string) => {
    const amount = Number(raw.replace(',', '.'));
    const known = recipe.ingredients.some(item => unit(item.unit)?.[1] === 'count' && Math.abs(item.amount - amount) < 1e-8
      && normalize(item.name).split(/[^\p{L}]+/u).filter(token => token.length >= 3).some(token => normalize(word).startsWith(token.slice(0, Math.max(3, token.length - 2)))));
    if (!known) return original;
    const number = String(Number((amount * ratio).toPrecision(12)));
    return `${raw.includes(',') ? number.replace('.', ',') : number} ${word}`;
  }));
  return { ...recipe, servings, instructions, ingredients: recipe.ingredients.map(item => ({ ...item, amount: item.amount * ratio })) };
}
