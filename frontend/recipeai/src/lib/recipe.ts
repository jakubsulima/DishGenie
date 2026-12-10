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
  updatedAt?: string;
  visibility?: 'PRIVATE' | 'PUBLIC';
  canManage?: boolean;
  fridgeCoverage?: { available?: string[]; missing?: RecipeIngredient<string | number | null>[];
    unresolved?: RecipeIngredient<string | number | null>[]; coverageRatio?: number; reasonCodes?: string[]; explanation?: string };
}

export function recipeQuantity(amount: number, unit: string, locale: string): string {
  const whole = Math.floor(amount), remainder = amount - whole;
  const fraction = unit === 'pcs' ? [[.25, '¼'], [.5, '½'], [.75, '¾']].find(([value]) => Math.abs(remainder - Number(value)) < .00001) : undefined;
  const shown = fraction ? `${whole || ''}${fraction[1]}` : new Intl.NumberFormat(locale, amount > 0 && amount < 0.001 ? { maximumSignificantDigits: 3 } : { maximumFractionDigits: 3 }).format(amount);
  return `${shown} ${unit === 'pcs' && locale === 'pl' ? 'szt.' : unit}`.trim();
}

export function scaleRecipe<T extends RecipeContent<string | number | null, string | number>>(recipe: T, servings: number): T {
  if (recipe.servings === servings || !recipe.servings) return recipe;
  const ratio = servings / recipe.servings;
  if (!Number.isInteger(servings) || servings < 1 || servings > 100 || !Number.isInteger(recipe.servings) || recipe.servings < 1)
    throw new Error('Servings must be between 1 and 100.');
  const unit = (value: string) => ({ g: [1, 'mass'], kg: [1000, 'mass'], ml: [1, 'volume'], l: [1000, 'volume'], pcs: [1, 'count'], szt: [1, 'count'], 'szt.': [1, 'count'] })[value] as [number, string] | undefined;
  const normalize = (value: string) => value.toLocaleLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/\p{M}/gu, '');
  const instructions = recipe.instructions.map(step => step.replace(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s*(kg|ml|pcs|szt\.?|g|l)(?!\p{L})/gu, (original, raw: string, rawUnit: string) => {
    const amount = Number(raw.replace(',', '.')), selected = unit(rawUnit);
    if (!selected || !recipe.ingredients.some(item => { const source = unit(item.unit);
      return typeof item.amount === 'number' && source && source[1] === selected[1] && Math.abs(source[0] * Number(item.amount) - selected[0] * amount) < 1e-8;
    })) return original;
    const number = String(Number((amount * ratio).toPrecision(12)));
    return `${raw.includes(',') ? number.replace('.', ',') : number} ${rawUnit}`;
  }).replace(/(?<![\d.,])(\d+(?:[.,]\d+)?)\s+(\p{L}+)/gu, (original, raw: string, word: string) => {
    const amount = Number(raw.replace(',', '.'));
    const known = recipe.ingredients.some(item => typeof item.amount === 'number' && unit(item.unit)?.[1] === 'count' && Math.abs(item.amount - amount) < 1e-8
      && normalize(item.name).split(/[^\p{L}]+/u).filter(token => token.length >= 3).some(token => normalize(word).startsWith(token.slice(0, Math.max(3, token.length - 2)))));
    if (!known) return original;
    const number = String(Number((amount * ratio).toPrecision(12)));
    return `${raw.includes(',') ? number.replace('.', ',') : number} ${word}`;
  }));
  return { ...recipe, servings, instructions, ingredients: recipe.ingredients.map(item => ({ ...item, amount: typeof item.amount === 'number' ? item.amount * ratio : item.amount })) };
}
