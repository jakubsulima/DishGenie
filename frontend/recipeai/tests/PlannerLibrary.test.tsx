import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { LanguageProvider } from '../src/context/languageContext';
import SimplePlanStart from '../src/components/SimplePlanStart';
import SimplePlanMeals from '../src/components/SimplePlanMeals';
import { listPlannerRecipes, importPlannerRecipe, savePlannerRecipe } from '../src/lib/plannerRecipes';
import { getShoppingPreferences, type MealPlan } from '../src/lib/mealPlans';
import { scalePlanRecipe } from '../src/lib/simpleMealPlan';
import { recipeQuantity } from '../src/lib/recipe';
import { shoppingQuantity } from '../src/lib/shoppingQuantity';

vi.mock('../src/context/offersAccessContext', () => ({ useOffersAccessStatus: () => false, useOffersAccess: () => false }));
vi.mock('../src/lib/plannerRecipes', () => ({ listPlannerRecipes: vi.fn(), importPlannerRecipe: vi.fn(), savePlannerRecipe: vi.fn() }));
vi.mock('../src/lib/mealPlans', async original => ({ ...await original<typeof import('../src/lib/mealPlans')>(), getShoppingPreferences: vi.fn() }));
const recipe = { id: 12, name: 'Saved rice', description: 'Lunch', locale: 'pl' as const, servings: 4, timeToPrepare: '20 min',
  ingredients: [{ name: 'ryż', amount: 400, unit: 'g' }, { name: 'jajka', amount: 3, unit: 'pcs' }],
  instructions: ['Ugotuj 400 g ryżu przez 20 minut w temperaturze 100°C. Dodaj 3 jajka.'], nutrition: { calories: 300, protein: 10 } };
const fixture = (): MealPlan => ({ id: 'plan', version: 3, createdAt: '2026-12-09', plan: { schemaVersion: 5, status: 'DRAFT',
  settings: { requestId: 'plan', startDate: '2026-12-09', dayCount: 1, servings: 2, mealTypes: ['LUNCH'], stores: ['LIDL'], budget: null, locale: 'pl', maxMinutes: 45 },
  slots: [{ id: 'meal', date: '2026-12-09', mealType: 'LUNCH', servings: 2, locked: false, skipped: false, recipe,
    generationId: null, generationStatus: null, generationStartedAt: null }], shopping: null } });
beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear();
  vi.mocked(getShoppingPreferences).mockResolvedValue(null);
  vi.mocked(listPlannerRecipes).mockResolvedValue({ content: [recipe], last: true });
});
const wrap = (element: React.ReactNode) => render(<LanguageProvider initialLocale="en"><MemoryRouter>{element}</MemoryRouter></LanguageProvider>);

test('selecting a saved recipe before planning assigns a dated meal without generating it', async () => {
  const create = vi.fn().mockResolvedValue(undefined);
  wrap(<SimplePlanStart scope="start-test" userId={7} busy={false} onCreate={create} onDraftChange={vi.fn()} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Add saved recipe' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Add saved recipe' }));
  fireEvent.click(await screen.findByRole('button', { name: /Saved rice/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Use this recipe' }));
  fireEvent.click(screen.getByRole('button', { name: 'Plan without promotions' }));
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ savedMeals: [expect.objectContaining({ recipeId: 12, servings: 2, mealType: 'LUNCH' })] }));
  expect(importPlannerRecipe).not.toHaveBeenCalled(); expect(savePlannerRecipe).not.toHaveBeenCalled();
});

test('recipe details can save the meal under a new library name', async () => {
  const plan=fixture(); vi.mocked(savePlannerRecipe).mockResolvedValue({ ...recipe, id: 13 });
  wrap(<SimplePlanMeals plan={plan} job={null} waitingForJob={false} generationError="" error="" disabled={false} busy={false}
    onResume={vi.fn()} onStop={vi.fn()} onDraftChange={vi.fn()} run={async operation => operation()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Saved rice' }));
  expect(screen.getByText('1½ pcs')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Save in my recipes' }));
  fireEvent.change(screen.getByLabelText('Recipe name'), { target: { value: 'My two portions' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save recipe' }));
  await screen.findByText('Saved in my recipes');
  expect(savePlannerRecipe).toHaveBeenCalledWith(plan, 'meal', 'My two portions');
});

test('proportional scaling updates explicit ingredient amounts but preserves cooking time, temperature and original data', () => {
  const half=scalePlanRecipe(recipe,2);
  expect(half.ingredients.map(item=>item.amount)).toEqual([200,1.5]);
  expect(half.instructions).toEqual(['Ugotuj 200 g ryżu przez 20 minut w temperaturze 100°C. Dodaj 1.5 jajka.']);
  expect(half.nutrition).toEqual(recipe.nutrition);
  expect(scalePlanRecipe(half,4).ingredients).toEqual(recipe.ingredients);
  expect(recipe.ingredients[0].amount).toBe(400);
  expect(recipeQuantity(1.5,'pcs','pl')).toBe('1½ szt.');
  expect(shoppingQuantity(1.5,'pcs','pl')).toBe('1,5 szt.');
});
