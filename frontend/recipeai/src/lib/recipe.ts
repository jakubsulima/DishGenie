/** Shared recipe content; metadata belongs to the library or meal, not the dish. */
export interface RecipeIngredient<Amount = number> { name: string; amount: Amount; unit: string }
export interface RecipeIssue { severity: 'ERROR' | 'WARNING'; code: string; ingredient: string | null; message: string }
export interface RecipeContent<Amount = number, NutritionAmount = number> {
  name: string;
  description?: string;
  timeToPrepare: string;
  servings?: number;
  locale?: 'pl' | 'en';
  ingredients: RecipeIngredient<Amount>[];
  instructions: string[];
  nutrition?: { calories?: NutritionAmount | null; protein?: NutritionAmount | null; carbs?: NutritionAmount | null; fats?: NutritionAmount | null } | null;
  consistencyIssues?: RecipeIssue[];
}
export interface LibraryRecipe extends RecipeContent { id: number; servings: number; visibility?: 'PRIVATE' | 'PUBLIC'; canManage?: boolean }
/** Compatibility at the legacy reader boundary, never a separate stored recipe format. */
export interface RecipeView extends RecipeContent<string | number | null, string | number> {
  title: string;
  id?: string;
  visibility?: 'PRIVATE' | 'PUBLIC';
  canManage?: boolean;
  fridgeCoverage?: { available?: string[]; missing?: RecipeIngredient<string | number | null>[];
    unresolved?: RecipeIngredient<string | number | null>[]; coverageRatio?: number; reasonCodes?: string[]; explanation?: string };
}

export function recipeQuantity(amount: number, unit: string, locale: string): string {
  const whole = Math.floor(amount), remainder = amount - whole;
  const fraction = unit === 'pcs' ? [[.25, '¼'], [.5, '½'], [.75, '¾']].find(([value]) => Math.abs(remainder - Number(value)) < .00001) : undefined;
  const shown = fraction ? `${whole || ''}${fraction[1]}` : new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(amount);
  return `${shown} ${unit === 'pcs' && locale === 'pl' ? 'szt.' : unit}`.trim();
}
