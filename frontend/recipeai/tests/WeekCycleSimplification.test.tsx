import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { LanguageProvider } from '../src/context/languageContext';
import WeekCycleWorkspace from '../src/components/WeekCycleWorkspace';
import ShoppingVisitDock from '../src/components/ShoppingVisitDock';
import { apiClient } from '../src/lib/hooks';
import ShoppingTripPanel from '../src/components/ShoppingTripPanel';
import MealPlanForm from '../src/components/MealPlanForm';
import PlanShoppingGroups from '../src/components/PlanShoppingGroups';
import type { MealPlan, PlanRecipe } from '../src/lib/mealPlans';
import * as cycle from '../src/lib/weekCycle';
import * as plans from '../src/lib/mealPlans';

vi.mock('../src/context/fridgeContext', async original => ({ ...await original<typeof import('../src/context/fridgeContext')>(), useFridge: () => ({ fridgeItems: [], updateFridgeItem: vi.fn(), removeFridgeItem: vi.fn(), refreshFridgeItems: vi.fn().mockResolvedValue(undefined) }) }));
vi.mock('../src/lib/weekCycle', async original => ({ ...await original<typeof cycle>(), shoppingPreview: vi.fn(), listTrips: vi.fn(), pendingManual: vi.fn(), cycleResources: vi.fn(), previewChange: vi.fn(), applyChange: vi.fn(), replayPendingTrip: vi.fn(), confirmTrip: vi.fn(), retryTripImport: vi.fn(), readyPortions: vi.fn(), prepareTrip: vi.fn(), cookingPreview: vi.fn(), cookBatch: vi.fn(), eatPortions: vi.fn(), undoCooking: vi.fn() }));
vi.mock('../src/lib/mealPlans', async original => ({ ...await original<typeof plans>(), getMealPlan: vi.fn(), getWeekGeneration: vi.fn(), listMealPlans: vi.fn(), getShoppingPreferences: vi.fn(), latestPlanRevision: vi.fn().mockResolvedValue({}), previewRevision: vi.fn(), applyRevision: vi.fn() }));
vi.mock('../src/lib/planPricing', () => ({ getOffers: vi.fn().mockResolvedValue({ offers: [], sourceStatus: 'MANUAL_REVIEW_ONLY' }) }));
vi.mock('../src/components/MealPlanPricing', () => ({ default: () => null }));
vi.mock('../src/lib/hooks', async original => ({...await original<typeof import('../src/lib/hooks')>(),apiClient:vi.fn()}));
vi.mock('../src/lib/posthog', () => ({ captureEvent: vi.fn() }));

const recipe: PlanRecipe = { name: 'Rice bowl', description: 'Rice and vegetables', timeToPrepare: '20 min', servings: 2, ingredients: [{ name: 'rice', amount: 300, unit: 'g' }], instructions: ['Cook rice.'] };
const shopping = { calculatedAt: '2026-11-08T10:00:00Z', checkedKeys: [], items: [{ key: 'rice', name: 'rice', amount: 300, unit: 'g', usedFromFridge: 0, slotIds: ['slot'], needsReview: false }] };
const plan: MealPlan = { id: 'plan', version: 1, createdAt: '2026-11-08T10:00:00Z', plan: { schemaVersion: 4, status: 'DRAFT', settings: { requestId: 'request', startDate: '2026-11-09', dayCount: 1, servings: 2, mealTypes: ['LUNCH'], stores: ['LIDL'], budget: null, locale: 'en', maxMinutes: 45 }, slots: [{ id: 'slot', date: '2026-11-09', mealType: 'LUNCH', servings: 2, locked: false, skipped: false, recipe, generationId: null, generationStatus: null, generationStartedAt: null }], shopping, cycle: { exceptions: [], priorityFridgeIds: [], inventoryReview: false, batches: [{ id: 'batch', recipe, cookingDate: '2026-11-09', portions: 2, status: 'PLANNED', allocations: [{ slotId: 'slot', portions: 2, status: 'PLANNED' }], inventoryOperationId: null, inventoryReview: false, storage: null }] } } };
const trip: cycle.ShoppingTrip = { id: 'trip', version: 1, planId: 'plan', status: 'IN_PROGRESS', createdAt: '2026-11-08T10:00:00Z', trip: { inventoryOperationId: null, completedAt: null, lines: [{ id: 'line', source: 'PLAN', manualItemId: null, requirementKey: 'rice', name: 'rice', needed: 400, fromHome: 0, toBuy: 400, unit: 'g', needsReview: false, slotIds: ['slot'], state: 'IN_BASKET', purchasedAmount: null, purchasedUnit: null, importToFridge: false, importStatus: null, actualPrice: null, suggestedAmount: 500, department: 'DRY', store: 'LIDL', packages: 1 }] } };

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(apiClient).mockReset();
  vi.mocked(cycle.shoppingPreview).mockResolvedValue(shopping);
  vi.mocked(cycle.listTrips).mockResolvedValue([]);
  vi.mocked(cycle.pendingManual).mockResolvedValue([]);
  vi.mocked(cycle.cycleResources).mockResolvedValue({ inventoryFingerprint: 'stock', overlappingPlanIds: [], readyPortions: [] });
  vi.mocked(cycle.readyPortions).mockResolvedValue([]);
  vi.mocked(cycle.replayPendingTrip).mockResolvedValue(null);
  vi.mocked(plans.getShoppingPreferences).mockResolvedValue(null);
  vi.mocked(plans.listMealPlans).mockResolvedValue([]);
  vi.mocked(plans.getMealPlan).mockResolvedValue(plan);
  vi.mocked(plans.getWeekGeneration).mockResolvedValue(null);
});

function renderWeek(entry = '/MealPlanner?plan=plan', current = plan, onSaved = vi.fn()) {
  return render(<LanguageProvider initialLocale="en"><MemoryRouter initialEntries={[entry]}><WeekCycleWorkspace plan={current} onSaved={onSaved} onGenerate={vi.fn()} onResume={vi.fn()} onStop={vi.fn()} job={null} busy={false} onNextWeek={vi.fn()} onDraftChange={vi.fn()} onBusyChange={vi.fn()} /></MemoryRouter></LanguageProvider>);
}

function renderShopping(entry = '/ShoppingList?plan=plan') {
  return render(<LanguageProvider initialLocale="en"><MemoryRouter initialEntries={[entry]}><ShoppingVisitDock manual={<p>Manual extras</p>} /></MemoryRouter></LanguageProvider>);
}

test('legacy today link opens the week and meal actions stay in one menu', async () => {
  renderWeek('/MealPlanner?plan=plan&view=today');
  await screen.findByRole('button', { name: 'Create shopping list' });
  expect(screen.queryByRole('navigation', { name: 'Plan views' })).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Shopping list' })).not.toBeInTheDocument();
  expect(cycle.shoppingPreview).not.toHaveBeenCalled();
  expect(cycle.listTrips).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Cook for two days' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Mark as cooked' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Meal options' }));
  expect(screen.getByRole('button', { name: 'Mark as cooked' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Cook for two days' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Servings and planning' }));
  expect(screen.getByRole('button', { name: 'Cook for two days' })).toBeVisible();
});

test('stock warnings belong to Shopping and do not displace meals in Week', async () => {
  vi.mocked(cycle.cycleResources).mockResolvedValue({ inventoryFingerprint: 'stock', overlappingPlanIds: ['other-week'], readyPortions: [] });
  const week = renderWeek();
  await screen.findByRole('button', { name: 'Create shopping list' });
  expect(screen.queryByText('Another active week uses these stocks. Recalculate before shopping.')).not.toBeInTheDocument();
  week.unmount();
  renderShopping();
  expect(await screen.findByText('Another active week uses these stocks. Recalculate before shopping.')).toBeVisible();
  expect(cycle.prepareTrip).not.toHaveBeenCalled();
});

test('shopping waits for the week job and uses the completed plan version', async () => {
  const ready = { ...plan, version: 2 };
  const job = { id: 'job', planId: plan.id, completed: 0, total: 1, error: null };
  vi.mocked(plans.getWeekGeneration).mockResolvedValueOnce({ ...job, status: 'QUEUED' })
    .mockResolvedValue({ ...job, completed: 1, status: 'COMPLETED' });
  vi.mocked(plans.getMealPlan).mockResolvedValueOnce(plan).mockResolvedValueOnce(plan).mockResolvedValue(ready);
  vi.mocked(cycle.prepareTrip).mockResolvedValue(trip);

  renderShopping();
  expect(await screen.findByText('Your shopping list will be ready when meal planning finishes.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Start shopping' })).toBeDisabled();
  expect(cycle.shoppingPreview).not.toHaveBeenCalled();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Start shopping' })).toBeEnabled(), { timeout: 4500 });
  fireEvent.click(screen.getByRole('button', { name: 'Start shopping' }));
  expect(cycle.prepareTrip).toHaveBeenCalledWith(ready, []);
});

test('recipe screen scales ingredients to prepared portions and keeps the cooking action in its footer', async () => {
  const shared = structuredClone(plan);
  shared.plan.cycle!.batches[0].portions = 4;
  renderWeek('/MealPlanner?plan=plan', shared);
  await screen.findByRole('button', { name: 'Create shopping list' });
  const openRecipe = screen.getByRole('button', { name: 'Rice bowl' });
  openRecipe.focus();
  fireEvent.click(openRecipe);
  const dialog = screen.getByRole('dialog', { name: 'Monday, November 9 · Lunch' });
  expect(await within(dialog).findByText('600 g')).toBeVisible();
  expect(within(dialog).getByText(/4 servings/)).toBeVisible();
  expect(within(dialog).getByRole('heading', { name: 'Ingredients' })).toBeVisible();
  expect(within(dialog).getByRole('heading', { name: 'Instructions' })).toBeVisible();
  expect(within(dialog).getByRole('button', { name: 'Mark as cooked' })).toBeVisible();
  expect(document.body.style.overflow).toBe('hidden');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
  expect(document.body.style.overflow).not.toBe('hidden');
  expect(screen.getByRole('button', { name: 'Rice bowl' })).toHaveFocus();
});

test('swap shows the proposed recipe before applying and hides unchanged shopping rows', async () => {
  const afterRecipe = { ...recipe, name: 'Vegetable rice', description: 'A different dinner', instructions: ['Steam the vegetables.'] };
  vi.mocked(cycle.previewChange).mockResolvedValue({ id: 'preview', planVersion: 1, inventoryFingerprint: 'stock', expiresAt: '2026-11-09T10:00:00Z', after: { ...plan.plan, slots: [{ ...plan.plan.slots[0], recipe: afterRecipe }] }, shoppingBefore: shopping, shoppingAfter: shopping, unusedProducts: [], affectedSlots: ['slot'] });
  renderWeek();
  await screen.findByRole('button', { name: 'Create shopping list' });
  fireEvent.click(screen.getByRole('button', { name: 'Meal options' }));
  fireEvent.click(screen.getByRole('button', { name: 'Swap' }));
  const dialog = await screen.findByRole('dialog', { name: 'Change and shopping impact' });
  expect(within(dialog).getByRole('heading', { name: 'Vegetable rice' })).toBeVisible();
  expect(within(dialog).getByText('Before: Rice bowl')).toBeVisible();
  expect(within(dialog).getByText('Shopping requirements are unchanged.')).toBeVisible();
  expect(cycle.applyChange).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByText('Recipe details'));
  expect(within(dialog).getByText('Steam the vegetables.')).toBeVisible();
});

test('changing servings closes meal options before showing the versioned preview', async () => {
  vi.mocked(cycle.previewChange).mockResolvedValue({ id: 'servings-preview', planVersion: 1, inventoryFingerprint: 'stock', expiresAt: '2026-11-09T10:00:00Z', after: { ...plan.plan, slots: [{ ...plan.plan.slots[0], servings: 3 }] }, shoppingBefore: shopping, shoppingAfter: shopping, unusedProducts: [], affectedSlots: ['slot'] });
  renderWeek();
  await screen.findByRole('button', { name: 'Create shopping list' });
  fireEvent.click(screen.getByRole('button', { name: 'Meal options' }));
  fireEvent.click(screen.getByRole('button', { name: 'Servings and planning' }));
  fireEvent.click(screen.getByRole('button', { name: 'Increase servings' }));
  await screen.findByRole('dialog', { name: 'Change and shopping impact' });
  expect(screen.queryByRole('dialog', { name: 'Meal options' })).not.toBeInTheDocument();
  expect(document.querySelectorAll('dialog[open]')).toHaveLength(1);
  expect(cycle.previewChange).toHaveBeenCalledWith(plan, { action: 'SERVINGS', slotId: 'slot', portions: 3 });
  expect(cycle.applyChange).not.toHaveBeenCalled();
});

test('purchase confirmation starts compact and submits corrected quantities and the explicit fridge choice', async () => {
  vi.mocked(cycle.confirmTrip).mockResolvedValue({ ...trip, version: 2, status: 'COMPLETED' });
  render(<LanguageProvider initialLocale="en"><MemoryRouter><ShoppingTripPanel trip={trip} onSaved={vi.fn()} /></MemoryRouter></LanguageProvider>);
  expect(screen.getByRole('checkbox', { name: /rice/ })).toHaveAccessibleName(/500 g/);
  fireEvent.click(screen.getByRole('button', { name: 'Finish shopping' }));
  const dialog = screen.getByRole('dialog', { name: 'Confirm actual purchases' });
  expect(within(dialog).getByText('rice · 500 g')).toBeVisible();
  expect(within(dialog).getByLabelText('Amount')).not.toBeVisible();
  fireEvent.click(within(dialog).getByText('Edit purchase'));
  fireEvent.change(within(dialog).getByRole('spinbutton', { name: 'Amount' }), { target: { value: '750' } });
  fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Add to fridge' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Confirm purchases' }));
  await waitFor(() => expect(cycle.confirmTrip).toHaveBeenCalledWith(trip, [{ lineId: 'line', amount: 750, unit: 'g', importToFridge: false, actualPrice: null }]));
});

test('shopping separates confirmed needs, uncertain stock and covered items without duplicating rows', () => {
  const current=structuredClone(trip);
  const base=current.trip.lines[0];
  current.trip.lines=[base,
    {...base,id:'uncertain',name:'salt',needed:3,fromHome:3,toBuy:0,suggestedAmount:0,needsReview:true,state:'NEEDED'},
    {...base,id:'unknown',name:'oil',needed:null,fromHome:0,toBuy:null,suggestedAmount:null,needsReview:false,state:'NEEDED'},
    {...base,id:'covered',name:'beans',needed:200,fromHome:200,toBuy:0,suggestedAmount:0,state:'NEEDED'},
    {...base,id:'manual',name:'soap',source:'MANUAL',needed:null,toBuy:null,suggestedAmount:null,needsReview:true,state:'NEEDED'}];
  render(<LanguageProvider initialLocale="en"><MemoryRouter><ShoppingTripPanel trip={current} onSaved={vi.fn()}/></MemoryRouter></LanguageProvider>);
  const buy=screen.getByRole('region',{name:'To buy'});
  expect(within(buy).queryByRole('checkbox',{name:/rice/})).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('In basket (1)'));
  expect(within(screen.getByRole('region',{name:'In basket'})).getByRole('checkbox',{name:/rice/})).toBeVisible();
  expect(within(buy).getByRole('checkbox',{name:/soap/})).toBeVisible();
  expect(screen.getByText('salt')).not.toBeVisible();
  fireEvent.click(screen.getByText('Check at home (2)'));
  const review=screen.getByRole('region',{name:'Check at home'});
  expect(within(review).getByRole('checkbox',{name:/salt/})).toHaveAccessibleName('salt · Check amount');
  expect(within(review).getByRole('checkbox',{name:/oil/})).toBeVisible();
  expect(screen.getByText('beans')).not.toBeVisible();
  fireEvent.click(screen.getByText('At home (1)'));
  const home=screen.getByRole('region',{name:'At home'});
  expect(within(home).getByText('beans')).toBeVisible();
  expect(within(home).queryByRole('checkbox')).not.toBeInTheDocument();
  expect(screen.getAllByText('beans')).toHaveLength(1);
  expect(cycle.confirmTrip).not.toHaveBeenCalled();
});

test('embedded shopping keeps uncertain stock collapsed and preserves explicit basket choices across disclosure toggles', async () => {
  const current = structuredClone(trip);
  const uncertain = { ...current.trip.lines[0], id: 'uncertain', name: 'salt', needed: 3, fromHome: 3, toBuy: 0, suggestedAmount: 0, needsReview: true, state: 'NEEDED' as const };
  current.trip.lines.push(uncertain);
  const saved = structuredClone(current);
  saved.version++;
  saved.trip.lines[1].state = 'IN_BASKET';
  vi.mocked(apiClient).mockResolvedValue(saved);
  render(<LanguageProvider initialLocale="en"><MemoryRouter><ShoppingTripPanel embedded trip={current} onSaved={vi.fn()} /></MemoryRouter></LanguageProvider>);
  const toggle = screen.getByText('Check at home (1)');
  expect(screen.getAllByText('salt')).toHaveLength(1);
  expect(screen.getByText('salt')).not.toBeVisible();
  expect(screen.queryByRole('region', { name: 'At home' })).not.toBeInTheDocument();
  fireEvent.click(toggle);
  const review = screen.getByRole('region', { name: 'Check at home' });
  expect(within(review).getByText('Check stock and units before deciding how much to buy.')).toBeVisible();
  const salt = within(review).getByRole('checkbox', { name: 'salt · Check amount' });
  expect(salt).not.toBeChecked();
  fireEvent.click(salt);
  await waitFor(() => expect(apiClient).toHaveBeenCalledWith('v4/shopping-trips/trip/lines/uncertain',true,expect.objectContaining({version:1,state:'IN_BASKET'})));
  expect(screen.queryByRole('region',{name:'Check at home'})).not.toBeInTheDocument();
  expect(screen.getByText('salt',{selector:'strong'})).not.toBeVisible();
  fireEvent.click(screen.getByText('In basket (2)'));
  expect(within(screen.getByRole('region',{name:'In basket'})).getByRole('checkbox',{name:'salt · Check amount'})).toBeChecked();
  expect(screen.getAllByText('salt',{selector:'strong'})).toHaveLength(1);
  expect(cycle.confirmTrip).not.toHaveBeenCalled();
});

test('completed purchases keep actual quantities and appear only once', () => {
  const current=structuredClone(trip);current.status='COMPLETED';
  current.trip.lines=[{...current.trip.lines[0],toBuy:0,fromHome:400,purchasedAmount:500,purchasedUnit:'g',importStatus:'IMPORTED'}];
  render(<LanguageProvider initialLocale="en"><MemoryRouter><ShoppingTripPanel trip={current} onSaved={vi.fn()}/></MemoryRouter></LanguageProvider>);
  expect(screen.getByText('Actually purchased: 500 g')).toBeVisible();
  expect(screen.getAllByText('rice')).toHaveLength(1);
  expect(screen.getByRole('checkbox',{name:/rice/})).toBeDisabled();
  expect(screen.queryByText(/At home \(/)).not.toBeInTheDocument();
});

test('cooked meals expose eating and portion management without obsolete planning controls', async () => {
  const current=structuredClone(plan);current.plan.cycle!.batches[0].status='COOKED';
  renderWeek('/MealPlanner?plan=plan',current);
  await screen.findByRole('button',{name:'Create shopping list'});
  expect(screen.queryByRole('button',{name:'Swap'})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Meal options'}));
  expect(screen.getByRole('button',{name:'Mark portions eaten'})).toBeEnabled();
  expect(screen.getByRole('button',{name:'Manage portions'})).toBeEnabled();
  expect(screen.queryByRole('button',{name:'Edit recipe'})).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Servings and planning'})).not.toBeInTheDocument();
  expect(screen.queryByRole('button',{name:'Skip meal'})).not.toBeInTheDocument();
});

test('an eaten meal keeps its recipe readable without an empty options menu', async () => {
  const current=structuredClone(plan);current.plan.cycle!.batches[0].status='COOKED';
  current.plan.cycle!.batches[0].allocations[0].status='EATEN';
  renderWeek('/MealPlanner?plan=plan',current);
  await screen.findByText('Eaten');
  expect(screen.queryByRole('button',{name:'Meal options'})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Rice bowl'}));
  expect(screen.getByRole('dialog',{name:'Monday, November 9 · Lunch'})).toBeVisible();
});

test('a remotely generating meal blocks conflicting week changes while recipes stay readable', async () => {
  const current=structuredClone(plan);
  current.plan.slots[0].generationStatus='RUNNING';current.plan.slots[0].generationStartedAt=new Date().toISOString();
  renderWeek('/MealPlanner?plan=plan',current);
  await screen.findByText('Planning a meal…');
  expect(screen.getByRole('button',{name:'Plan next week'})).toBeDisabled();
  fireEvent.click(screen.getByRole('button',{name:'Rice bowl'}));
  expect(screen.getByRole('dialog',{name:'Monday, November 9 · Lunch'})).toBeVisible();
  expect(screen.getByRole('button',{name:'Mark as cooked'})).toBeDisabled();
  expect(screen.getByRole('button',{name:'Swap'})).toBeDisabled();
});

test('moving a meal offers only empty unlocked destinations', async () => {
  const current=structuredClone(plan),base=current.plan.slots[0];
  current.plan.slots.push({...base,id:'occupied'}, {...base,id:'locked',locked:true,recipe:null}, {...base,id:'empty',recipe:null});
  renderWeek('/MealPlanner?plan=plan',current);
  await screen.findByRole('button',{name:'Create shopping list'});
  fireEvent.click(screen.getAllByRole('button',{name:'Meal options'})[0]);
  fireEvent.click(screen.getByRole('button',{name:'Servings and planning'}));
  fireEvent.click(screen.getByRole('button',{name:'Move meal'}));
  const options=within(screen.getByRole('combobox',{name:'Target meal'})).getAllByRole('option');
  expect(options.map(option=>(option as HTMLOptionElement).value)).toEqual(['','empty']);
});

test('historical purchases use actual units and never describe past stock as current stock', () => {
  const current=structuredClone(trip);current.status='COMPLETED';
  current.trip.lines=[{...current.trip.lines[0],purchasedAmount:750,purchasedUnit:'g',importStatus:'NOT_REQUESTED'},
    {...current.trip.lines[0],id:'unbought',name:'salt',state:'NEEDED',needsReview:true},
    {...current.trip.lines[0],id:'covered',name:'beans',state:'NEEDED',toBuy:0,fromHome:400}];
  render(<LanguageProvider initialLocale="en"><MemoryRouter><ShoppingTripPanel trip={current} onSaved={vi.fn()}/></MemoryRouter></LanguageProvider>);
  expect(within(screen.getByRole('region',{name:'Purchased'})).getByRole('checkbox',{name:'rice · 750 g'})).toBeDisabled();
  expect(within(screen.getByRole('region',{name:'Not purchased'})).getByText('salt')).toBeVisible();
  expect(screen.queryByRole('region',{name:'To buy'})).not.toBeInTheDocument();
  expect(screen.queryByText(/At home \(/)).not.toBeInTheDocument();
});

test('retrying a fridge import preserves the actual purchased unit and unknown quantity', async () => {
  const current=structuredClone(trip);current.status='COMPLETED';
  current.trip.lines=[{...current.trip.lines[0],purchasedAmount:0.75,purchasedUnit:'kg',importToFridge:true,importStatus:'SKIPPED_UNIT',actualPrice:9.99},
    {...current.trip.lines[0],id:'unknown',name:'salt',purchasedAmount:null,purchasedUnit:'g',importToFridge:true,importStatus:'SKIPPED_AMOUNT'}];
  vi.mocked(cycle.retryTripImport).mockResolvedValue({...current,version:2});
  render(<LanguageProvider initialLocale="en"><MemoryRouter><ShoppingTripPanel trip={current} onSaved={vi.fn()}/></MemoryRouter></LanguageProvider>);
  fireEvent.click(screen.getByRole('button',{name:'Shopping options'}));
  fireEvent.click(screen.getByRole('button',{name:'Complete skipped fridge imports'}));
  const dialog=screen.getByRole('dialog',{name:'Confirm actual purchases'});
  expect(within(dialog).getByText('rice · 0.75 kg')).toBeVisible();
  expect(within(dialog).getByText('salt · Check amount g')).toBeVisible();
  fireEvent.click(within(dialog).getByRole('button',{name:'Confirm purchases'}));
  await waitFor(()=>expect(cycle.retryTripImport).toHaveBeenCalledWith(current,[
    {lineId:'line',amount:0.75,unit:'kg',importToFridge:true,actualPrice:9.99},
    {lineId:'unknown',amount:null,unit:'g',importToFridge:true,actualPrice:null}
  ]));
});

test('legacy shopping uses the same sections and preserves original checklist keys', () => {
  const check=vi.fn();
  const current=structuredClone(plan);
  current.plan.shopping={...shopping,items:[shopping.items[0],
    {...shopping.items[0],key:'uncertain',name:'salt',amount:0,usedFromFridge:3,needsReview:true},
    {...shopping.items[0],key:'covered',name:'beans',amount:0,usedFromFridge:200}]};
  render(<LanguageProvider initialLocale="en"><MemoryRouter><PlanShoppingGroups plan={current} disabled={false} onCheck={check}/></MemoryRouter></LanguageProvider>);
  fireEvent.click(within(screen.getByRole('region',{name:'To buy'})).getByRole('checkbox',{name:'rice'}));
  expect(check).toHaveBeenCalledWith('rice',true);
  expect(screen.getByText('salt')).not.toBeVisible();
  fireEvent.click(screen.getByText('Check at home (1)'));
  expect(within(screen.getByRole('region',{name:'Check at home'})).getByText('salt')).toBeVisible();
  fireEvent.click(screen.getByText('At home (1)'));
  expect(within(screen.getByRole('region',{name:'At home'})).queryByRole('checkbox')).not.toBeInTheDocument();
});

test('exceptions show one selected day and retain edits when another day is selected', async () => {
  const onCreate = vi.fn();
  render(<MemoryRouter><LanguageProvider initialLocale="en"><MealPlanForm busy={false} onCreate={onCreate} /></LanguageProvider></MemoryRouter>);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Plan the week' })).toBeEnabled());
  expect(screen.queryByText('Choose a day to adjust its meals.')).not.toBeVisible();
  fireEvent.click(screen.getByText('Customize'));
  fireEvent.click(screen.getByText('Exceptions this week'));
  expect(screen.queryByRole('spinbutton', { name: 'Time limit for this meal' })).not.toBeInTheDocument();
  const exceptions = screen.getByText('Choose a day to adjust its meals.').parentElement!;
  const days = within(exceptions).getAllByRole('button');
  fireEvent.click(days[0]);
  expect(screen.getAllByRole('spinbutton', { name: 'Time limit for this meal' })).toHaveLength(2);
  fireEvent.click(screen.getAllByRole('checkbox', { name: /Away from home/ })[0]);
  fireEvent.click(days[1]);
  fireEvent.change(screen.getAllByRole('spinbutton', { name: 'Time limit for this meal' })[0], { target: { value: '15' } });
  fireEvent.click(screen.getByRole('button', { name: 'Plan the week' }));
  expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ weekExceptions: [expect.objectContaining({ skipped: true }), expect.objectContaining({ maxMinutes: 15 })] }));
});

test('shopping opens a read-only preview with promotions after the list and primary action', async () => {
 renderShopping();
 await screen.findByText('rice');
 expect(within(screen.getByRole('region',{name:'To buy'})).queryByRole('checkbox')).not.toBeInTheDocument();
 const offers=screen.getByRole('button',{name:'Promotions'}); expect(offers).toHaveAttribute('aria-expanded','false');
 expect(screen.queryByRole('button',{name:'Load offers'})).not.toBeInTheDocument();
 const action=screen.getByRole('button',{name:'Start shopping'});
 expect(action.compareDocumentPosition(offers)&Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 expect(screen.getByRole('button',{name:'Shopping history'})).toHaveAttribute('aria-expanded','false');
 expect(cycle.prepareTrip).not.toHaveBeenCalled();
});

test('v4 has one recipe editor for manual and AI changes, and keeps its draft when closed and reopened', async () => {
 const onSaved=vi.fn();
 vi.mocked(cycle.previewChange).mockResolvedValue({id:'revision',planVersion:1,inventoryFingerprint:'stock',after:{...plan.plan,slots:[{...plan.plan.slots[0],recipe:{...recipe,name:'Corrected rice',servings:3}}]},shoppingBefore:shopping,shoppingAfter:shopping,affectedSlots:['slot'],unusedProducts:[],expiresAt:new Date(Date.now()+900000).toISOString()});
 vi.mocked(cycle.applyChange).mockResolvedValue({...plan,version:2});
 renderWeek('/MealPlanner?plan=plan',plan,onSaved);
 fireEvent.click(screen.getByRole('button',{name:'Meal options'}));
 expect(screen.getAllByRole('button',{name:'Edit recipe'})).toHaveLength(1);
 expect(screen.queryByRole('button',{name:'More recipe changes'})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Edit recipe'}));
 const editor=screen.getByRole('dialog',{name:'Edit recipe'});
 expect(within(editor).getByLabelText('Change type')).toHaveValue('MANUAL');
 fireEvent.change(within(editor).getByLabelText('Recipe name'),{target:{value:'Manual draft'}});
 fireEvent.change(within(editor).getByLabelText('Servings'),{target:{value:'3'}});
 fireEvent.change(within(editor).getByLabelText('Change type'),{target:{value:'SIMPLIFY'}});
 expect(within(editor).getByText('AI changes use your recipe allowance.')).toBeVisible();
 fireEvent.change(within(editor).getByLabelText('Change type'),{target:{value:'MANUAL'}});
 expect(within(editor).getByLabelText('Recipe name')).toHaveValue('Manual draft');
 fireEvent.click(within(editor).getByRole('button',{name:'Close'}));
 fireEvent.click(screen.getByRole('button',{name:'Meal options'})); fireEvent.click(screen.getByRole('button',{name:'Edit recipe'}));
 expect(within(editor).getByLabelText('Recipe name')).toHaveValue('Manual draft');
 fireEvent.click(within(editor).getByRole('button',{name:'Preview change'}));
 await within(editor).findByRole('heading',{name:'Corrected rice'});
 expect(cycle.previewChange).toHaveBeenCalledWith(plan,expect.objectContaining({action:'RECIPE',slotId:'slot',recipe:expect.objectContaining({name:'Manual draft',servings:3})}));
 expect(plans.previewRevision).not.toHaveBeenCalled();
 expect(cycle.applyChange).not.toHaveBeenCalled();
 fireEvent.click(within(editor).getByRole('button',{name:'Apply this change'}));
 await waitFor(()=>expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({version:2})));
 expect(cycle.applyChange).toHaveBeenCalledWith(plan,'revision');
});

test('cooked meals keep eating separate and route storage, release and undo through Manage portions', async () => {
 const cooked=structuredClone(plan); cooked.plan.cycle!.batches[0].status='COOKED';
 cooked.plan.cycle!.batches[0].allocations[0].status='PLANNED';
 const onSaved=vi.fn(); vi.mocked(cycle.eatPortions).mockResolvedValue({...cooked,version:2});
 renderWeek('/MealPlanner?plan=plan',cooked,onSaved);
 fireEvent.click(screen.getByRole('button',{name:'Meal options'}));
 expect(screen.queryByRole('button',{name:'Undo cooking'})).not.toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Mark portions eaten'})).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Manage portions'}));
 const management=screen.getByRole('dialog',{name:'Manage portions'});
 for(const name of ['Stored','Frozen','Discarded']) expect(within(management).getByRole('radio',{name})).toBeVisible();
 expect(within(management).getByRole('button',{name:'Undo cooking'})).not.toBeVisible();
 fireEvent.click(within(management).getByText('More portion actions'));
 for(const name of ['Release these portions','Undo cooking']) expect(within(management).getByRole('button',{name})).toBeVisible();
 fireEvent.click(within(management).getByRole('button',{name:'Close'}));
 fireEvent.click(screen.getByRole('button',{name:'Meal options'})); fireEvent.click(screen.getByRole('button',{name:'Mark portions eaten'}));
 await waitFor(()=>expect(cycle.eatPortions).toHaveBeenCalledWith(cooked,cooked.plan.slots[0]));
 expect(cycle.cookBatch).not.toHaveBeenCalled(); expect(cycle.undoCooking).not.toHaveBeenCalled();
});

test('discarded cooking shows its state and offers no eating action', async () => {
 const discarded=structuredClone(plan);discarded.plan.cycle!.batches[0].status='COOKED';discarded.plan.cycle!.batches[0].storage='DISCARDED';
 renderWeek('/MealPlanner?plan=plan',discarded);
 await screen.findByRole('button',{name:'Create shopping list'});
 expect(screen.getByText('Discarded · 2 servings')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Meal options'}));
 expect(screen.queryByRole('button',{name:'Mark portions eaten'})).not.toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Manage portions'})).toBeVisible();
});

test('cooking confirmation cannot submit the same operation twice while pending', async () => {
 let finish:(saved:MealPlan)=>void=()=>{};
 vi.mocked(cycle.cookingPreview).mockResolvedValue({batchId:'batch',version:1,inventoryFingerprint:'stock',portions:2,changes:[],uncovered:{...shopping,items:[]},allocations:[{slotId:'slot',portions:2,status:'PLANNED'}]});
 vi.mocked(cycle.cookBatch).mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
 renderWeek();await screen.findByRole('button',{name:'Create shopping list'});
 fireEvent.click(screen.getByRole('button',{name:'Meal options'}));fireEvent.click(screen.getByRole('button',{name:'Mark as cooked'}));
 const dialog=await screen.findByRole('dialog',{name:'Confirm cooking'});
 const confirm=within(dialog).getByRole('button',{name:'Confirm cooking'});
 fireEvent.click(confirm);fireEvent.click(confirm);
 expect(cycle.cookBatch).toHaveBeenCalledOnce();
 finish({...plan,version:2});
 await waitFor(()=>expect(dialog).not.toBeVisible());
});


test('future requirements recalculate through current-list options without mixing with history', async () => {
 vi.mocked(cycle.listTrips).mockResolvedValue([trip]); vi.mocked(cycle.prepareTrip).mockResolvedValue(trip);
 renderShopping();
 const list=await screen.findByRole('region',{name:'Shopping list'});
 expect(cycle.prepareTrip).not.toHaveBeenCalled();
 fireEvent.click(within(list).getByRole('button',{name:'Shopping options'}));
 const recalculate = within(list).getByRole('button', {name:'Recalculate list'});
 await waitFor(() => expect(recalculate).toBeEnabled());
 fireEvent.click(recalculate);
 await waitFor(()=>expect(cycle.prepareTrip).toHaveBeenCalledWith(plan,[]));
 expect(screen.getByRole('button',{name:'Shopping history'})).toHaveAttribute('aria-expanded','false');
});

test('shopping opened from navigation finds the preferred week without creating a visit', async () => {
  vi.mocked(plans.listMealPlans).mockResolvedValue([{id:'plan',version:1,startDate:plans.localDateInput(),dayCount:7,status:'DRAFT',plannedSlots:1,totalSlots:1}]);
  renderShopping('/ShoppingList');
  await screen.findByRole('button',{name:'Start shopping'});
  expect(plans.getMealPlan).toHaveBeenCalledWith('plan');
  fireEvent.click(screen.getByRole('button',{name:'List options'}));
  expect(screen.getByRole('combobox',{name:'List source'})).toHaveValue('plan');
  expect(screen.getByRole('link',{name:'Back to meal plan'})).toHaveAttribute('href','/MealPlanner?plan=plan');
  expect(cycle.prepareTrip).not.toHaveBeenCalled();
});

test.each([4, 5])('an active visit takes precedence over a preferred schema %i plan', async schemaVersion => {
  vi.mocked(cycle.listTrips).mockResolvedValue([trip]);
  vi.mocked(plans.listMealPlans).mockResolvedValue([{id:'other',version:1,startDate:plans.localDateInput(),dayCount:7,status:'DRAFT',plannedSlots:1,totalSlots:1,schemaVersion}]);
  renderShopping('/ShoppingList');
  await screen.findByRole('button',{name:'Finish shopping'});
  expect(plans.getMealPlan).toHaveBeenCalledWith('plan');
  expect(plans.getMealPlan).not.toHaveBeenCalledWith('other');
  expect(screen.getByRole('checkbox',{name:/rice/})).toBeChecked();
  expect(cycle.prepareTrip).not.toHaveBeenCalled();
});

test('a plan-specific shopping link never opens another weeks active visit', async () => {
  vi.mocked(cycle.listTrips).mockResolvedValue([{...trip,planId:'other'}]);
  renderShopping();
  await screen.findByRole('button',{name:'Start shopping'});
  expect(screen.queryByRole('button',{name:'Finish shopping'})).not.toBeInTheDocument();
  expect(cycle.prepareTrip).not.toHaveBeenCalled();
});

test('pending extras join the plan only after starting shopping explicitly', async () => {
  vi.mocked(cycle.pendingManual).mockResolvedValue([{id:42,name:'Soap',amount:null,unit:null}]);
  vi.mocked(cycle.prepareTrip).mockImplementation(async()=>{
    vi.mocked(cycle.listTrips).mockResolvedValue([trip]);
    return trip;
  });
  renderShopping();
  await screen.findByRole('button',{name:'Start shopping'});
  fireEvent.click(await screen.findByText('Additional products',{selector:'summary'}));
  fireEvent.click(screen.getByRole('checkbox',{name:'Soap'}));
  expect(cycle.prepareTrip).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Start shopping'}));
  await waitFor(()=>expect(cycle.prepareTrip).toHaveBeenCalledWith(plan,[42]));
  await screen.findByRole('button',{name:'Finish shopping'});
});

test('manual extras remain accessible when the saved-week index is temporarily offline', async () => {
  vi.mocked(plans.listMealPlans).mockRejectedValueOnce(new Error('offline'));
  renderShopping('/ShoppingList?manual=1');
  expect(await screen.findByText('Manual extras')).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('Could not load the latest data.');
  expect(cycle.prepareTrip).not.toHaveBeenCalled();
});
