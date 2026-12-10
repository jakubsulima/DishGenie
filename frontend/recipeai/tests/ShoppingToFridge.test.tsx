import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import ShoppingList from '../src/pages/ShoppingList';
import { LanguageProvider } from '../src/context/languageContext';
import { fetchShoppingList, syncShoppingList } from '../src/lib/shoppingList';
import { applyFridgeOperation } from '../src/lib/fridgeOperations';

vi.mock('../src/lib/shoppingChecklist', async original => ({ ...await original<typeof import('../src/lib/shoppingChecklist')>(),
  getMealPlanWorkspace: vi.fn().mockResolvedValue({ activePlanId: null, preparingPlanId: null }) }));
vi.mock('../src/lib/shoppingList', async original => ({ ...await original<typeof import('../src/lib/shoppingList')>(), fetchShoppingList: vi.fn(), syncShoppingList: vi.fn() }));
vi.mock('../src/lib/fridgeOperations', () => ({ applyFridgeOperation: vi.fn() }));
vi.mock('../src/context/context', () => ({ useUser: () => ({ user: { id: 7 } }) }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(fetchShoppingList).mockResolvedValue([{ id: 'milk', name: 'Milk', amount: 1, unit: 'l', checked: false, createdAt: new Date().toISOString() }]);
  vi.mocked(syncShoppingList).mockImplementation(async items => items);
});
function show() { return render(<LanguageProvider initialLocale="en"><MemoryRouter><ShoppingList /></MemoryRouter></LanguageProvider>); }

test('checking and undoing a manual item never changes the fridge or starts a shopping session', async () => {
  show();
  const milk = await screen.findByRole('checkbox', { name: 'Milk' });
  await waitFor(() => expect(milk).toBeEnabled());
  fireEvent.click(milk);
  await waitFor(() => expect(syncShoppingList).toHaveBeenCalledWith([expect.objectContaining({ id: 'milk', checked: true })]));
  expect(screen.getByText('Checked items', { exact: false })).toBeVisible();
  expect(screen.queryByRole('button', { name: /Finish shopping|Start shopping|Cancel shopping/ })).not.toBeInTheDocument();
  expect(applyFridgeOperation).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Milk' })).not.toBeChecked());
});

test('manual corrections and removal save only the shopping list', async () => {
  show();
  await screen.findByRole('checkbox', { name: 'Milk' });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Edit Milk' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Edit Milk' }));
  fireEvent.change(screen.getByLabelText('Amount (optional)'), { target: { value: '2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(syncShoppingList).toHaveBeenCalledWith([expect.objectContaining({ id: 'milk', amount: 2, checked: false })]));
  fireEvent.click(screen.getByRole('button', { name: 'Edit Milk' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove product' }));
  await waitFor(() => expect(syncShoppingList).toHaveBeenLastCalledWith([]));
  expect(applyFridgeOperation).not.toHaveBeenCalled();
});
