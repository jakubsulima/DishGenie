import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { LanguageProvider } from '../src/context/languageContext';
import SimplePlanShopping from '../src/components/SimplePlanShopping';
import PlanChecklistAction from '../src/components/PlanChecklistAction';
import { getMealPlan, type MealPlan } from '../src/lib/mealPlans';
import { createShoppingChecklist, previewShoppingChecklist, sendChecklistCommand } from '../src/lib/shoppingChecklist';

vi.mock('../src/context/context', () => ({ useUser: () => ({ user: { id: 7 } }) }));
vi.mock('../src/lib/mealPlans', async original => ({ ...await original<typeof import('../src/lib/mealPlans')>(), getMealPlan: vi.fn() }));
vi.mock('../src/lib/shoppingChecklist', async original => ({ ...await original<typeof import('../src/lib/shoppingChecklist')>(), createShoppingChecklist: vi.fn(), previewShoppingChecklist: vi.fn(), sendChecklistCommand: vi.fn() }));
const fixture = (): MealPlan => ({ id: 'plan', version: 3, createdAt: '2026-12-08T12:00:00Z', plan: {
  schemaVersion: 5, status: 'DRAFT', settings: { requestId: 'plan', startDate: '2026-12-08', dayCount: 1, servings: 2,
    mealTypes: ['LUNCH'], stores: ['LIDL'], budget: null, locale: 'pl', maxMinutes: 45 },
  slots: [{ id: 'meal', date: '2026-12-08', mealType: 'LUNCH', servings: 2, skipped: false, locked: false,
    recipe: { name: 'Rice bowl', description: '', timeToPrepare: '20 min', servings: 2, ingredients: [{ name: 'Rice', amount: 100, unit: 'g' }], instructions: ['Cook rice.'] },
    generationId: null, generationStatus: null, generationStartedAt: null }],
  shopping: { frozen: true, calculatedAt: '2026-12-08T12:00:00Z', checkedKeys: [],
    items: [{ key: 'rice', name: 'Rice', amount: 100, unit: 'g', slotIds: ['meal'], usedFromFridge: 0, needsReview: false }] },
} });
function show(plan = fixture()) { return render(<LanguageProvider initialLocale="en"><MemoryRouter><SimplePlanShopping initial={plan} /></MemoryRouter></LanguageProvider>); }
const ticked = (plan: MealPlan, checked = true): MealPlan => ({ ...plan, version: plan.version + 1,
  plan: { ...plan.plan, shopping: { ...plan.plan.shopping!, checkedKeys: checked ? ['rice'] : [] } } });
beforeEach(() => { vi.clearAllMocks(); vi.mocked(getMealPlan).mockResolvedValue(fixture()); vi.mocked(previewShoppingChecklist).mockResolvedValue({ version: 3, inventoryFingerprint: "stock", items: [] }); });

test('rapid checking and undo are immediate but save in sequence with the acknowledged version', async () => {
  let finish: (plan: MealPlan) => void = () => {};
  vi.mocked(sendChecklistCommand).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce({ ...fixture(), version: 5 });
  show();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Rice' }));
  expect(screen.getByText('Checked items', { exact: false })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(screen.getByRole('checkbox', { name: 'Rice' })).not.toBeChecked();
  expect(sendChecklistCommand).toHaveBeenCalledTimes(1);
  finish(ticked(fixture()));
  await waitFor(() => expect(sendChecklistCommand).toHaveBeenCalledTimes(2));
  expect(vi.mocked(sendChecklistCommand).mock.calls[1][1]).toMatchObject({ version: 4, change: { action: 'CHECK', key: 'rice', checked: false } });
  expect(screen.queryByRole('button', { name: /Finish shopping|Start shopping/ })).not.toBeInTheDocument();
});

test('a lost response keeps the original command and version across reopening', async () => {
  vi.mocked(sendChecklistCommand).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(ticked(fixture()));
  const first = show();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Rice' }));
  await screen.findByRole('alert');
  const original = vi.mocked(sendChecklistCommand).mock.calls[0][1];
  first.unmount(); show();
  await waitFor(() => expect(sendChecklistCommand).toHaveBeenCalledTimes(2));
  expect(vi.mocked(sendChecklistCommand).mock.calls[1][1]).toEqual(original);
});

test('a conflict preserves the edit and retries against the latest plan only after an explicit retry', async () => {
  vi.mocked(sendChecklistCommand).mockRejectedValueOnce({ status: 409 }).mockResolvedValueOnce({ ...fixture(), version: 10 });
  vi.mocked(getMealPlan).mockResolvedValue({ ...fixture(), version: 9 });
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Rice' }));
  fireEvent.change(screen.getByLabelText('Amount (optional)'), { target: { value: '250' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('alert');
  expect(sendChecklistCommand).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Edit Rice' })).toHaveTextContent('250 g');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(sendChecklistCommand).toHaveBeenCalledTimes(2));
  expect(vi.mocked(sendChecklistCommand).mock.calls[1][1]).toMatchObject({ version: 9, change: { action: 'EDIT', key: 'rice', amount: 250 } });
});

test('opening an uncreated list only links back to the planner', () => {
  const plan = fixture(); plan.plan.shopping = null; show(plan);
  expect(screen.getByRole('link', { name: 'Back to meal plan' })).toBeVisible();
  expect(createShoppingChecklist).not.toHaveBeenCalled();
  expect(sendChecklistCommand).not.toHaveBeenCalled();
});

test('creating a checklist is explicit and an existing checklist opens directly', async () => {
  const plan = fixture(); plan.plan.shopping = null;
  vi.mocked(createShoppingChecklist).mockResolvedValue(fixture());
  const first = render(<LanguageProvider initialLocale="en"><MemoryRouter><PlanChecklistAction plan={plan} /></MemoryRouter></LanguageProvider>);
  expect(createShoppingChecklist).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Create shopping list' }));
  await waitFor(() => expect(createShoppingChecklist).toHaveBeenCalledOnce());
  first.unmount();
  render(<LanguageProvider initialLocale="en"><MemoryRouter><PlanChecklistAction plan={fixture()} /></MemoryRouter></LanguageProvider>);
  expect(screen.getByRole('link', { name: /Open shopping list/ })).toHaveAttribute('href', '/ShoppingList?plan=plan');
  expect(createShoppingChecklist).toHaveBeenCalledOnce();
});

test('uncertain stock review can confirm enough for this list without changing fridge stock', async () => {
  const plan=fixture(); plan.plan.shopping=null;
  vi.mocked(previewShoppingChecklist).mockResolvedValue({ version: 3, inventoryFingerprint: 'reviewed-stock', items: [{ ...fixture().plan.shopping!.items[0], needsReview: true }] });
  vi.mocked(createShoppingChecklist).mockResolvedValue(fixture());
  render(<LanguageProvider initialLocale="en"><MemoryRouter><PlanChecklistAction plan={plan} /></MemoryRouter></LanguageProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Create shopping list' }));
  await screen.findByRole('heading', { name: 'Check uncertain home stock' });
  expect(createShoppingChecklist).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Home stock decision'), { target: { value: 'HOME' } });
  fireEvent.click(screen.getAllByRole('button', { name: 'Create shopping list' }).at(-1)!);
  await waitFor(() => expect(createShoppingChecklist).toHaveBeenCalledWith(plan, [{ key: 'rice', decision: 'HOME' }], 'reviewed-stock'));
});

test('skipping the stock review creates a list without treating uncertain products as available', async () => {
  const plan=fixture(); plan.plan.shopping=null;
  vi.mocked(previewShoppingChecklist).mockResolvedValue({ version: 3, inventoryFingerprint: 'stock', items: [{ ...fixture().plan.shopping!.items[0], needsReview: true }] });
  vi.mocked(createShoppingChecklist).mockResolvedValue(fixture());
  render(<LanguageProvider initialLocale="en"><MemoryRouter><PlanChecklistAction plan={plan} /></MemoryRouter></LanguageProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Create shopping list' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Skip checking' }));
  await waitFor(() => expect(createShoppingChecklist).toHaveBeenCalledWith(plan, [], undefined));
});

test('package advice and meal quantities stay in item details while the list shows its original quantity', async () => {
  const plan=fixture(); const row=plan.plan.shopping!.items[0];
  row.meals=[{ slotId:'meal', date:'2026-12-08', mealType:'LUNCH', recipeName:'Rice bowl', amount:200, unit:'g', ingredientNames:['Rice'] }];
  row.packageHint={ productName:'Rice bag',store:'LIDL',packageAmount:250,unit:'g',packages:1,leftoverAmount:150,conditions:'Example package',validTo:'2026-12-31',sourceUrl:'https://example.com/offer' };
  show(plan);
  expect(screen.getByRole('button',{name:'Edit Rice'})).toHaveTextContent('100 g');
  expect(screen.queryByText(/Package suggestion/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Edit Rice'}));
  expect(await screen.findByText('Package suggestion: 1 × 250 g')).toBeVisible();
  expect(screen.getByRole('link',{name:/Rice bowl/})).toHaveAttribute('href','/MealPlanner?plan=plan#meal-slot-meal');
  expect(screen.getByText('200 g')).toBeVisible();
  expect(sendChecklistCommand).not.toHaveBeenCalled();
});
