import { apiClient } from './hooks';
import { cycleMutation } from './weekCycle';
import type { MealPlan } from './mealPlans';
import type { LibraryRecipe } from './recipe';

export const listPlannerRecipes = (search: string, page = 0, signal?: AbortSignal) =>
  apiClient<{ content: LibraryRecipe[]; last: boolean }>(`v4/planner-recipes?search=${encodeURIComponent(search)}&page=${page}`, false, null, { signal });
export const importPlannerRecipe = (plan: MealPlan, slotId: string, recipeId: number, servings: number, replaceOccupied: boolean) =>
  cycleMutation<MealPlan>(`library-import:${plan.id}:${slotId}`, `v4/meal-plans/${plan.id}/slots/${slotId}/library`,
    { version: plan.version, recipeId, servings, replaceOccupied });
export const savePlannerRecipe = (plan: MealPlan, slotId: string, name: string) =>
  cycleMutation<LibraryRecipe>(`library-export:${plan.id}:${slotId}`, `v4/meal-plans/${plan.id}/slots/${slotId}/library/save`,
    { version: plan.version, name });
