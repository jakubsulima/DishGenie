import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useState } from 'react';
import { expect, test, vi } from 'vitest';
import { LanguageProvider } from '../src/context/languageContext';
import RecipeReader from '../src/components/RecipeReader';
import PlannerDialog from '../src/components/PlannerDialog';
import type { RecipeView } from '../src/lib/recipe';
import type { PlanRecipe } from '../src/lib/mealPlans';

const recipe: RecipeView = { title: 'Rice', name: 'Rice', servings: 2, timeToPrepare: '20 min',
  description: 'A quick meal', ingredients: [{ name: 'rice', amount: 200, unit: 'g' }],
  instructions: ['Cook 200 g rice for 20 minutes at 100°C.'], nutrition: { calories: 300 } };
const wrap = (children: React.ReactNode) => render(<LanguageProvider initialLocale="en"><MemoryRouter>{children}</MemoryRouter></LanguageProvider>);

function Editable({ save, persistServings = false }: { save: (draft: PlanRecipe) => Promise<void>; persistServings?: boolean }) {
  const [current, setCurrent] = useState(recipe);
  return <RecipeReader recipe={current} persistServings={persistServings} onSave={async draft => {
    await save(draft); const saved = { ...draft, title: draft.name }; setCurrent(saved); return saved;
  }} />;
}

test('library calculator is read-only until explicit editing; editor inherits displayed servings without scaling twice', async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  wrap(<Editable save={save} />);
  fireEvent.click(screen.getByRole('button', { name: 'Increase servings' }));
  fireEvent.click(screen.getByRole('button', { name: 'Increase servings' }));
  expect(screen.getByText('400 g')).toBeVisible();
  expect(screen.getByText('Cook 400 g rice for 20 minutes at 100°C.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Save serving changes' })).not.toBeInTheDocument();
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Edit recipe' }));
  expect(screen.getByLabelText('Quantity 1')).toHaveValue(400);
  expect(screen.getByLabelText('Instructions (one step per line)')).toHaveValue('Cook 400 g rice for 20 minutes at 100°C.');
  fireEvent.click(screen.getByRole('button', { name: 'Save recipe for 4 servings' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ servings: 4, ingredients: [{ name: 'rice', amount: 400, unit: 'g' }], nutrition: { calories: 300 } })));
  await screen.findByRole('heading', { name: 'Rice' });
  expect(screen.getByText('400 g')).toBeVisible();
});

test('planned servings and ingredient edits are saved as one draft; changing composition removes old nutrition', async () => {
  const save = vi.fn().mockResolvedValue(undefined);
  wrap(<Editable save={save} persistServings />);
  fireEvent.click(screen.getByRole('button', { name: 'Increase servings' }));
  expect(screen.getByRole('button', { name: 'Save serving changes' })).toBeVisible();
  expect(save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Edit recipe' }));
  expect(screen.getByLabelText('Quantity 1')).toHaveValue(300);
  fireEvent.change(screen.getByLabelText('Quantity 1'), { target: { value: '280' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save recipe for 3 servings' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ servings: 3, ingredients: [{ name: 'rice', amount: 280, unit: 'g' }], nutrition: null })));
});

test('historical calculator never exposes recipe mutation', () => {
  const save = vi.fn();
  wrap(<RecipeReader recipe={recipe} previewOnly persistServings onSave={save} />);
  fireEvent.click(screen.getByRole('button', { name: 'Increase servings' }));
  expect(screen.getByText('Preview servings')).toBeVisible();
  expect(screen.getByText('300 g')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Save|Edit recipe/ })).not.toBeInTheDocument();
  expect(save).not.toHaveBeenCalled();
});

test('a concurrent change preserves the editor draft and prevents silently overwriting the new version', () => {
  const save = vi.fn();
  const view = wrap(<RecipeReader recipe={recipe} onSave={save} />);
  fireEvent.click(screen.getByRole('button', { name: 'Edit recipe' }));
  fireEvent.change(screen.getByLabelText('Recipe name'), { target: { value: 'My draft' } });
  view.rerender(<LanguageProvider initialLocale="en"><MemoryRouter><RecipeReader recipe={{ ...recipe, name: 'Newer rice', title: 'Newer rice' }} onSave={save} /></MemoryRouter></LanguageProvider>);
  expect(screen.getByLabelText('Recipe name')).toHaveValue('My draft');
  expect(screen.getByRole('button', { name: 'Save recipe for 2 servings' })).toBeDisabled();
  expect(save).not.toHaveBeenCalled();
});

test('closing a dialog protects an unsaved draft', () => {
  const close = vi.fn();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
  wrap(<PlannerDialog open recipeScreen title="Recipe" onClose={close}><RecipeReader recipe={recipe} onSave={vi.fn()} /></PlannerDialog>);
  fireEvent.click(screen.getByRole('button', { name: 'Edit recipe' }));
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(confirm).toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Recipe name')).toHaveValue('Rice');
  confirm.mockRestore();
});
