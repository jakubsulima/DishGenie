import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode, useState } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { LanguageProvider } from "../src/context/languageContext";
import MealPlanPricing from "../src/components/MealPlanPricing";
import { localDateInput, selectPlanBasket, type MealPlan } from "../src/lib/mealPlans";
import { quoteMealPlan, type PlanQuote } from "../src/lib/planPricing";

vi.mock("../src/lib/planPricing", () => ({ quoteMealPlan: vi.fn() }));
vi.mock("../src/lib/mealPlans", async original => ({ ...await original<typeof import('../src/lib/mealPlans')>(), selectPlanBasket: vi.fn() }));
const today = localDateInput();
const plan: MealPlan = { id: "plan", version: 8, createdAt: new Date().toISOString(), plan: {
  schemaVersion: 1, status: "ACCEPTED", settings: { requestId: "plan", startDate: today, dayCount: 1, servings: 2,
    mealTypes: ["DINNER"], stores: ["LIDL", "BIEDRONKA"], budget: 50, locale: "en", maxMinutes: 30 },
  slots: [], shopping: { calculatedAt: new Date().toISOString(), checkedKeys: [], items: [] },
} };
const fixture = (): PlanQuote => ({ planId: plan.id, planVersion: 8, shoppingDate: today,
  calculatedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 900_000).toISOString(), budget: 50,
  baskets: [{ option: "LIDL", stores: ["LIDL"], knownTotal: 0, pricedItems: 0, missingItems: 1,
    budgetStatus: "INCOMPLETE", items: [{ key: "rice", name: "Rice", offer: null, packages: null,
      purchasedAmount: null, leftoverAmount: null, cost: null, missingReason: "NO_ELIGIBLE_OFFER" }] }] });
const show = () => render(<LanguageProvider initialLocale="en"><MealPlanPricing plan={plan} disabled={false} /></LanguageProvider>);
afterEach(() => { vi.clearAllMocks(); });

describe("Meal plan pricing", () => {
  test("does not present missing prices as a free basket or confirm budget", async () => {
    vi.mocked(quoteMealPlan).mockResolvedValue(fixture()); show();
    fireEvent.click(screen.getByRole("button", { name: "Compare prices" }));
    expect(await screen.findByText("No verified prices")).toBeVisible();
    expect(screen.getByText("Incomplete quote — budget not confirmed")).toBeVisible();
    expect(screen.queryByText("Estimated basket within budget")).not.toBeInTheDocument();
    expect(quoteMealPlan).toHaveBeenCalledWith(plan, today, []);
  });
  test("changing loyalty eligibility clears the previous quote and passes explicit eligibility", async () => {
    vi.mocked(quoteMealPlan).mockResolvedValue(fixture()); show();
    fireEvent.click(screen.getByRole("button", { name: "Compare prices" }));
    await screen.findByText("No verified prices");
    fireEvent.click(screen.getByLabelText("I have Lidl Plus"));
    expect(screen.queryByText("No verified prices")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Compare prices" }));
    await waitFor(() => expect(quoteMealPlan).toHaveBeenLastCalledWith(plan, today, ["LIDL"]));
  });
  test("shows actual package costs, leftovers, conditions and source", async () => {
    const quote = fixture(); const basket = quote.baskets[0];
    basket.knownTotal = 7.98; basket.pricedItems = 1; basket.missingItems = 0; basket.budgetStatus = "WITHIN_BUDGET";
    basket.items[0] = { key: "rice", name: "Rice", packages: 2, purchasedAmount: 800, leftoverAmount: 200, cost: 7.98,
      missingReason: null, offer: { id: "offer", version: 0, details: { store: "LIDL", productName: "Rice 400 g", packageAmount: 400, unit: "g",
        packagePrice: 3.99, minimumPackages: 2, packageMultiple: 1, maximumPackages: 4, loyaltyRequired: true,
        validFrom: today, validTo: today, sourceUrl: "https://www.lidl.pl/p/test-fixture", conditions: "Buy two with a coupon", verifiedAt: new Date().toISOString() } } };
    vi.mocked(quoteMealPlan).mockResolvedValue(quote); show();
    fireEvent.click(screen.getByRole("button", { name: "Compare prices" }));
    expect(await screen.findByText("Estimated basket within budget")).toBeVisible();
    fireEvent.click(screen.getByText("Shopping details and conditions"));
    expect(screen.getByText("Buy two with a coupon")).toBeVisible();
    expect(screen.getByText("Left after these meals: 200 g")).toBeVisible();
    expect(screen.getByRole("link", { name: "Offer source" })).toHaveAttribute("href", "https://www.lidl.pl/p/test-fixture");
  });
  test("expired quote no longer displays a valid budget claim", async () => {
    const quote = fixture(); quote.expiresAt = new Date(Date.now() - 1000).toISOString();
    vi.mocked(quoteMealPlan).mockResolvedValue(quote); show();
    fireEvent.click(screen.getByRole("button", { name: "Compare prices" }));
    expect(await screen.findByText("This quote has expired. Compare prices again before shopping.")).toBeVisible();
    expect(screen.queryByText("No verified prices")).not.toBeInTheDocument();
  });
  test("request failure gives a retry without displaying an old result", async () => {
    vi.mocked(quoteMealPlan).mockRejectedValue(new Error("offline")); show();
    fireEvent.click(screen.getByRole("button", { name: "Compare prices" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not price this plan");
    expect(screen.getByRole("button", { name: "Compare prices" })).toBeEnabled();
  });
});

test("an ongoing plan prices today's shopping without an impossible date window", async () => {
  const ongoing = structuredClone(plan);
  ongoing.plan.settings.startDate = localDateInput(-1);
  ongoing.plan.settings.shopping = { shoppingDate: localDateInput(-1), maxStores: 1, loyaltyStores: [], selectedOffers: [], confirmedCouponOffers: [], allowRepeats: false };
  const slot = { id: "past", date: localDateInput(-1), mealType: "DINNER" as const, servings: 2, locked: false, skipped: false, generationId: null, generationStatus: null, generationStartedAt: null,
    recipe: { name: "Rice", description: "", timeToPrepare: "20 min", servings: 2, ingredients: [{ name: "rice", amount: 100, unit: "g" }], instructions: ["Cook."] } };
  ongoing.plan.slots = [slot, { ...slot, id: "future", date: localDateInput(1) }];
  vi.mocked(quoteMealPlan).mockResolvedValue(fixture());
  render(<LanguageProvider initialLocale="en"><MealPlanPricing plan={ongoing} disabled={false} auto /></LanguageProvider>);
  await waitFor(() => expect(quoteMealPlan).toHaveBeenCalledWith(ongoing, today, []));
  expect(screen.getByLabelText("Shopping date")).toHaveValue(today);
  expect(screen.getByLabelText("Shopping date")).toHaveAttribute("max", localDateInput(1));
  expect(screen.getByRole("button", { name: "Compare prices" }).closest("form")!.checkValidity()).toBe(true);
});

test("a blank shopping date does not send a failing automatic quote request", async () => {
  vi.mocked(quoteMealPlan).mockResolvedValue(fixture());
  render(<LanguageProvider initialLocale="en"><MealPlanPricing plan={plan} disabled={false} auto /></LanguageProvider>);
  await screen.findByText("No verified prices");
  const previous = vi.mocked(quoteMealPlan).mock.calls.length;
  fireEvent.change(screen.getByLabelText("Shopping date"), { target: { value: "" } });
  await waitFor(() => expect(screen.getByRole("button", { name: "Compare prices" })).toBeDisabled());
  expect(quoteMealPlan).toHaveBeenCalledTimes(previous);
});

test("selecting a basket refreshes its new saved version and keeps the price visible", async () => {
  const initial = {...plan,plan:{...plan.plan,schemaVersion:4}};
  const saved: MealPlan = {...initial,version:9,plan:{...initial.plan,shopping:{...initial.plan.shopping!,basketOption:'LIDL'}}};
  vi.mocked(selectPlanBasket).mockResolvedValue(saved);
  vi.mocked(quoteMealPlan).mockImplementation(async current => ({...fixture(),planVersion:current.version,
    baskets:[{...fixture().baskets[0],knownTotal:7.98,pricedItems:1,missingItems:0,budgetStatus:'WITHIN_BUDGET',items:[]}]}));
  function Planner() {const [current,setCurrent]=useState(initial);return <MealPlanPricing plan={current} disabled={false} compact onSelected={setCurrent}/>;}
  render(<LanguageProvider initialLocale="en"><Planner/></LanguageProvider>);
  fireEvent.click(screen.getByText('Prices'));
  fireEvent.click(screen.getByRole('button',{name:'Compare prices'}));
  await screen.findByText('Estimated basket within budget');
  fireEvent.click(screen.getByRole('button',{name:'Use this basket for shopping'}));
  await waitFor(()=>expect(quoteMealPlan).toHaveBeenLastCalledWith(saved,today,[]));
  expect(await screen.findByText('Estimated basket within budget')).toBeVisible();
  expect(screen.queryByText('Prices are not available yet.')).not.toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Selected shopping basket'})).toHaveAttribute('aria-pressed','true');
});

test("opening a saved basket restores pricing without quoting again for unchanged polling snapshots", async () => {
  const saved:MealPlan={...plan,version:9,plan:{...plan.plan,schemaVersion:4,shopping:{...plan.plan.shopping!,basketOption:'LIDL'}}};
  vi.mocked(quoteMealPlan).mockResolvedValue({...fixture(),planVersion:9});
  const view=render(<LanguageProvider initialLocale="en"><MealPlanPricing plan={saved} disabled={false} compact/></LanguageProvider>);
  await waitFor(()=>expect(quoteMealPlan).toHaveBeenCalledWith(saved,today,[]));
  await screen.findByText(/Lidl.*No verified prices/);
  view.rerender(<LanguageProvider initialLocale="en"><MealPlanPricing plan={{...saved}} disabled={false} compact/></LanguageProvider>);
  expect(quoteMealPlan).toHaveBeenCalledTimes(1);
});

test("saving a private price refreshes an already compared plan", async () => {
  vi.mocked(quoteMealPlan).mockImplementation(async current=>({...fixture(),planVersion:current.version}));
  const view=render(<LanguageProvider initialLocale="en"><MealPlanPricing plan={plan} disabled={false}/></LanguageProvider>);
  fireEvent.click(screen.getByRole('button',{name:'Compare prices'}));
  await screen.findByText('No verified prices');
  const updated={...plan,version:9};
  view.rerender(<LanguageProvider initialLocale="en"><MealPlanPricing plan={updated} disabled={false}/></LanguageProvider>);
  await waitFor(()=>expect(quoteMealPlan).toHaveBeenLastCalledWith(updated,today,[]));
  expect(await screen.findByText('No verified prices')).toBeVisible();
});

test("quantity checks explain how to unblock a price instead of leaving a dead end", async () => {
  const quote=fixture();quote.baskets[0].items[0].missingReason='CHECK_QUANTITY';
  vi.mocked(quoteMealPlan).mockResolvedValue(quote);show();
  fireEvent.click(screen.getByRole('button',{name:'Compare prices'}));
  const link=await screen.findByRole('link',{name:'Check fridge quantities'});
  expect(link).toHaveAttribute('href','/Fridge');
  expect(screen.getByText('Some prices are blocked by uncertain quantities. Check fridge amounts and units, then compare prices again.')).toBeVisible();
});

test("an unchanged polling snapshot does not cancel a pending saved-basket quote", async () => {
  const saved:MealPlan={...plan,version:9,plan:{...plan.plan,shopping:{...plan.plan.shopping!,basketOption:'LIDL'}}};
  let finish!:(quote:PlanQuote)=>void;
  vi.mocked(quoteMealPlan).mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
  const view=render(<LanguageProvider initialLocale="en"><MealPlanPricing plan={saved} disabled={false} compact/></LanguageProvider>);
  await waitFor(()=>expect(quoteMealPlan).toHaveBeenCalledTimes(1));
  view.rerender(<LanguageProvider initialLocale="en"><MealPlanPricing plan={{...saved}} disabled={false} compact/></LanguageProvider>);
  finish({...fixture(),planVersion:9});
  expect(await screen.findByText(/Lidl.*No verified prices/)).toBeVisible();
  expect(quoteMealPlan).toHaveBeenCalledTimes(1);
});

test("a saved basket finishes loading when Strict Mode replays the initial effect", async () => {
  const saved:MealPlan={...plan,version:9,plan:{...plan.plan,shopping:{...plan.plan.shopping!,basketOption:'LIDL'}}};
  vi.mocked(quoteMealPlan).mockResolvedValue({...fixture(),planVersion:9});
  render(<StrictMode><LanguageProvider initialLocale="en"><MealPlanPricing plan={saved} disabled={false} compact/></LanguageProvider></StrictMode>);
  expect(await screen.findByText(/Lidl.*No verified prices/)).toBeVisible();
  expect(screen.queryByText('Checking prices...')).not.toBeInTheDocument();
});


test('one Prices disclosure exposes comparison and preserves a manual price without requoting on reopen', async () => {
 const quote=fixture(); quote.baskets[0].items[0].unit='g'; quote.baskets[0].items[0].requiredAmount=100;
 vi.mocked(quoteMealPlan).mockResolvedValue(quote);
 render(<LanguageProvider initialLocale="en"><MealPlanPricing plan={plan} disabled={false} compact onSelected={vi.fn()}/></LanguageProvider>);
 const prices=screen.getByRole('button',{name:'Prices'}); expect(prices).toHaveAttribute('aria-expanded','false');
 expect(quoteMealPlan).not.toHaveBeenCalled();
 fireEvent.click(prices); expect(screen.getByRole('button',{name:'Compare prices'})).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Compare prices'})); await screen.findByText('No verified prices');
 fireEvent.click(screen.getByRole('button',{name:'Shopping details and conditions'}));
 fireEvent.click(screen.getByRole('button',{name:'Add a known price'}));
 fireEvent.change(screen.getByLabelText('Price per package (PLN)'),{target:{value:'4.25'}});
 fireEvent.click(prices); fireEvent.click(prices);
 expect(screen.getByLabelText('Price per package (PLN)')).toHaveValue(4.25);
 expect(quoteMealPlan).toHaveBeenCalledTimes(1);
});
