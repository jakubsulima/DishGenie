import type { ReactNode } from 'react';
import { useLanguage } from '../context/languageContext';
import { recipeQuantity, scaleRecipe, type RecipeContent } from '../lib/recipe';
import RecipeWarnings from './RecipeWarnings';

export type DisplayRecipe = RecipeContent<string | number | null, string | number>;

/** Recipe content only: persistence and meal/library permissions belong to the caller. */
export default function RecipeDetails({ recipe, servings = recipe.servings, onServingsChange, previewOnly = false, children }: {
  recipe: DisplayRecipe; servings?: number; onServingsChange?: (servings: number) => void;
  previewOnly?: boolean; children?: ReactNode;
}) {
  const { t, locale } = useLanguage();
  const displayed = servings && recipe.servings ? scaleRecipe(recipe, servings) : recipe;
  const description = recipe.description?.trim() ?? '';
  const longDescription = description.length > 180;
  const shortDescription = longDescription ? `${description.slice(0, 177).trimEnd()}…` : description;
  const macros = [['Calories', 'calories', 'kcal'], ['Protein', 'protein', 'g'], ['Carbs', 'carbs', 'g'], ['Fats', 'fats', 'g']] as const;
  return <article className="recipe-details min-w-0 text-text">
    <header className="mb-5 space-y-3">
      <h1 className="break-words text-2xl font-bold leading-tight sm:text-3xl">{recipe.name}</h1>
      {description && (longDescription ? <details className="text-sm leading-6 text-text/75">
        <summary className="cursor-pointer">{shortDescription} <span className="font-semibold underline">{t('Full description')}</span></summary>
        <p className="mt-2">{description}</p>
      </details> : <p className="text-sm leading-6 text-text/75">{description}</p>)}
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        {recipe.locale && <span className="text-xs text-text/55">{t(recipe.locale === 'pl' ? 'Polish recipe' : 'English recipe')}</span>}
        {recipe.timeToPrepare && <span className="rounded-full bg-secondary px-3 py-2 font-semibold">{recipe.timeToPrepare}</span>}
        {servings != null && <div className="flex items-center gap-2">
          <span>{t(previewOnly ? 'Preview servings' : 'Servings')}</span>
          {onServingsChange && recipe.servings ? <>
            <button type="button" className="min-h-11 min-w-11 rounded-lg border border-primary/20 disabled:opacity-40" aria-label={t('Decrease servings')} disabled={servings <= 1} onClick={() => onServingsChange(servings - 1)}>−</button>
            <span className="min-w-6 text-center font-bold" aria-live="polite">{t('{count} servings', { count: servings })}</span>
            <button type="button" className="min-h-11 min-w-11 rounded-lg border border-primary/20 disabled:opacity-40" aria-label={t('Increase servings')} disabled={servings >= 100} onClick={() => onServingsChange(servings + 1)}>+</button>
          </> : <span className="font-bold">{t('{count} servings', { count: servings })}</span>}
        </div>}
      </div>
      {servings != null && recipe.servings != null && servings !== recipe.servings && <p className="text-xs leading-5 text-text/65">{t('Ingredient amounts follow the selected servings. Cooking time and temperature stay unchanged; cook in batches if needed.')}</p>}
      <RecipeWarnings recipe={recipe} />
    </header>
    {children}
    <div className="recipe-details-columns grid min-w-0 gap-7">
      <section className="min-w-0">
        <h2 className="mb-3 text-lg font-bold">{t('Ingredients')}</h2>
        <ul className="divide-y divide-primary/10">
          {displayed.ingredients.map((item, index) => <li key={index} className="flex min-w-0 justify-between gap-4 py-3 text-sm leading-6">
            <span className="min-w-0 break-words">{item.name}</span>
            <span className="shrink-0 text-right font-semibold">{typeof item.amount === 'number'
              ? recipeQuantity(item.amount, item.unit, locale)
              : item.amount == null || item.amount === '' ? t('Check amount') : `${item.amount} ${item.unit}`.trim()}</span>
          </li>)}
        </ul>
      </section>
      <section className="min-w-0">
        <h2 className="mb-3 text-lg font-bold">{t('Instructions')}</h2>
        <ol className="space-y-4">
          {displayed.instructions.map((step, index) => <li key={index} className="flex gap-3 rounded-xl bg-secondary/60 p-4">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent font-bold" aria-hidden="true">{index + 1}</span>
            <span className="min-w-0 break-words leading-7"><span className="sr-only">{index + 1}. </span>{step}</span>
          </li>)}
        </ol>
      </section>
    </div>
    {recipe.nutrition && <details className="mt-6 border-t border-primary/10 pt-2">
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">{t('Nutrition (estimated)')}</summary>
      <div className="grid grid-cols-2 gap-3 pb-3 sm:grid-cols-4">
        {macros.map(([label, key, unit]) => <div key={key} className="rounded-xl bg-secondary p-3 text-sm">
          <span className="block text-text/65">{t(label)}</span>
          <span className="font-semibold">{recipe.nutrition?.[key] == null || recipe.nutrition[key] === '' ? '—' : `${recipe.nutrition[key]} ${unit}`}</span>
        </div>)}
      </div>
    </details>}
  </article>;
}
