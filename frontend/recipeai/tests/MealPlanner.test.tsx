import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, MemoryRouter, Link } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { LanguageProvider } from "../src/context/languageContext";
import MealPlanner from "../src/pages/MealPlanner";
import ShoppingVisitDock from "../src/components/ShoppingVisitDock";
import MealPlanForm from "../src/components/MealPlanForm";
import * as api from "../src/lib/mealPlans";
import { getOffers } from "../src/lib/planPricing";
import type { MealPlan, PlanRecipe } from "../src/lib/mealPlans";

// jsdom does not implement scrolling.
HTMLElement.prototype.scrollIntoView ??= () => {};

const fridgeState = vi.hoisted(() => ({ items: [] as import('../src/context/fridgeContext').FridgeIngredient[], update: vi.fn(), remove: vi.fn() }));
vi.mock("../src/context/fridgeContext", async original => ({...await original<typeof import("../src/context/fridgeContext")>(), useFridge: () => ({fridgeItems: fridgeState.items, updateFridgeItem: fridgeState.update, removeFridgeItem: fridgeState.remove, refreshFridgeItems: vi.fn()})}));
vi.mock("../src/lib/weekCycle", async original => ({...await original<typeof import("../src/lib/weekCycle")>(), readyPortions: vi.fn().mockResolvedValue([]), listTrips: vi.fn().mockResolvedValue([])}));
vi.mock("../src/lib/mealPlans", async importOriginal => ({
  ...await importOriginal<typeof api>(),
  listMealPlans: vi.fn(), getMealPlan: vi.fn(),
  generatePlanSlot: vi.fn(), changePlanSlot: vi.fn(), acceptMealPlan: vi.fn(),
  checkPlanShopping: vi.fn(), refreshPlanShopping: vi.fn(), updatePlanSettings: vi.fn(),
  getShoppingPreferences: vi.fn(), startWeekGeneration: vi.fn(), getWeekGeneration: vi.fn(), cancelWeekGeneration: vi.fn(),
  getPlanningOffers: vi.fn(), replanFromOffers: vi.fn(),
  latestPlanRevision: vi.fn().mockResolvedValue({}), previewRevision: vi.fn(), applyRevision: vi.fn(), undoRevision: vi.fn(),
}));
vi.mock("../src/lib/planPricing", () => ({ getOffers: vi.fn().mockResolvedValue({ offers: [], sourceStatus: "MANUAL_REVIEW_ONLY" }), quoteMealPlan: vi.fn().mockResolvedValue({ planId: "plan-1", planVersion: 0, budget: null, shoppingDate: "2026-10-29", calculatedAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 900000).toISOString(), baskets: [] }) }));
vi.mock("../src/lib/posthog", () => ({ captureEvent: vi.fn() }));

const recipe: PlanRecipe = { name: "Rice bowl", description: "Simple", timeToPrepare: "20 min", servings: 2,
  ingredients: [{ name: "rice", amount: 300, unit: "g" }], instructions: ["Cook rice"] };
const fixture = (): MealPlan => ({ id: "plan-1", version: 0, createdAt: "2026-10-29T09:00:00Z",
  plan: { schemaVersion: 1, status: "DRAFT", settings: { requestId: "plan-1", startDate: "2026-10-29", dayCount: 1,
    servings: 2, mealTypes: ["LUNCH", "DINNER"], stores: ["LIDL", "BIEDRONKA"], budget: 300, locale: "en", maxMinutes: 45 },
  slots: ["LUNCH", "DINNER"].map((type, index) => ({ id: `slot-${index}`, date: "2026-10-29",
    mealType: type === "LUNCH" ? "LUNCH" : "DINNER", servings: 2, locked: false, skipped: false, recipe: null,
    generationId: null, generationStatus: null, generationStartedAt: null })), shopping: null } });
const renderPlanner = (entry = "/MealPlanner?plan=plan-1") => render(<LanguageProvider initialLocale="en"><RouterProvider router={createMemoryRouter([{ path: "/MealPlanner", element: <MealPlanner /> }, { path: "/ShoppingList", element: <ShoppingVisitDock manual={<p>Manual extras</p>} /> }], { initialEntries: [entry] })} /></LanguageProvider>);
const planOptions = () => fireEvent.click(screen.getByLabelText("Plan options"));
const mealOptions = (index = 0) => fireEvent.click(screen.getAllByRole("button", { name: "Meal options" })[index]);

beforeEach(() => {
  vi.clearAllMocks(); localStorage.clear(); fridgeState.items = [];
  vi.mocked(api.getPlanningOffers).mockImplementation(async plan => ({ version: plan.version, offers: [] }));
  vi.mocked(api.getShoppingPreferences).mockResolvedValue(null);
  vi.mocked(api.getWeekGeneration).mockResolvedValue(null);
  vi.mocked(api.listMealPlans).mockResolvedValue([]);
  vi.mocked(api.getMealPlan).mockResolvedValue(fixture());
});

describe("Meal planner", () => {
  test("uses Polish recipe content even when the interface is in English", async () => {
    const onCreate = vi.fn();
    render(<MemoryRouter><LanguageProvider initialLocale="en"><MealPlanForm busy={false} onCreate={onCreate} /></LanguageProvider></MemoryRouter>);
    const create = screen.getByRole("button", { name: "Plan the week" });
    await waitFor(() => expect(create).toBeEnabled()); fireEvent.click(create);
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ locale: "pl" }));
  });
  test("old forced promotion preferences do not override the practical default", async()=>{
    vi.mocked(api.getShoppingPreferences).mockResolvedValue({...fixture().plan.settings, planningMode:"PROMOTIONS_FIRST",cyclePreferences:false});
    const onCreate=vi.fn();render(<MemoryRouter><LanguageProvider initialLocale="en"><MealPlanForm busy={false} onCreate={onCreate}/></LanguageProvider></MemoryRouter>);
    await waitFor(()=>expect(screen.getByRole("button",{name:"Plan the week"})).toBeEnabled());fireEvent.click(screen.getByRole("button",{name:"Plan the week"}));
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({planningMode:"PRACTICAL"}));
  });
  test("creates a Polish week without a budget and defaults to one store", async () => {
    const onCreate = vi.fn();
    render(<MemoryRouter><LanguageProvider initialLocale="pl"><MealPlanForm busy={false} onCreate={onCreate} /></LanguageProvider></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole("button", { name: "Zaplanuj tydzień" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Zaplanuj tydzień" }));
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ budget: null, budgetMode: "NONE", stores: ["LIDL"],
      shopping: expect.objectContaining({ maxStores: 1, confirmedCouponOffers: [] }), locale: "pl", dayCount: 7 }));
  });
  test("saves an optional amount and explicit permission to split shopping", async () => {
    const onCreate = vi.fn();
    render(<MemoryRouter><LanguageProvider initialLocale="pl"><MealPlanForm busy={false} onCreate={onCreate} /></LanguageProvider></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole("button", { name: "Zaplanuj tydzień" })).toBeEnabled());
    fireEvent.click(screen.getByText("Dostosuj"));
    fireEvent.click(screen.getByText("Zakupy", { selector: "summary" }));
    fireEvent.change(screen.getByLabelText("Orientacyjna kwota (PLN, opcjonalnie)"), { target: { value: "250.50" } });
    fireEvent.click(screen.getByRole("button", { name: "Porównywanie sklepów i podział zakupów" }));
    fireEvent.click(screen.getByLabelText("Biedronka"));
    fireEvent.click(screen.getByLabelText("Zgadzam się na zakupy w dwóch sklepach"));
    fireEvent.click(screen.getByRole("button", { name: "Zaplanuj tydzień" }));
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ budget: 250.5, budgetMode: "SOFT", stores: ["LIDL", "BIEDRONKA"], shopping: expect.objectContaining({ maxStores: 2 }) }));
  });
  test("starts a durable week job with an idempotent request instead of scheduling browser AI calls", async () => {
    vi.mocked(api.startWeekGeneration).mockResolvedValue({ id: "job", planId: "plan-1", status: "QUEUED", completed: 0, total: 2, error: null });
    renderPlanner(); fireEvent.click(await screen.findByRole("button", { name: /Plan the week|Complete the week/ }));
    await waitFor(() => expect(api.startWeekGeneration).toHaveBeenCalledOnce());
    expect(api.generatePlanSlot).not.toHaveBeenCalled();
    expect(await screen.findByText("Starting your meal plan…")).toBeVisible();
    expect(screen.getByRole("progressbar", { name: "Meal planning progress" })).toHaveAttribute("value", "0");
    expect(screen.queryByRole("button", { name: /Plan the week|Complete the week/ })).not.toBeInTheDocument();
  });
  test("returning to a running week restores progress and prevents concurrent edits", async () => {
    vi.mocked(api.getWeekGeneration).mockResolvedValue({ id: "job", planId: "plan-1", status: "RUNNING", completed: 1, total: 2, error: null });
    renderPlanner();
    expect(await screen.findByText("Planning meals: 1/2")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Plan the week|Complete the week/ })).not.toBeInTheDocument();
    mealOptions();
    expect(screen.getByRole("button", { name: "Skip meal" })).toBeDisabled();
  });
  test("a failed week keeps saved dishes and allows retry of missing meals", async () => {
    const partial = fixture(); partial.version = 3; partial.plan.slots[0].recipe = recipe;
    vi.mocked(api.getMealPlan).mockResolvedValue(partial);
    vi.mocked(api.getWeekGeneration).mockResolvedValue({ id: "job", planId: "plan-1", status: "FAILED", completed: 1, total: 2, error: "GENERATION_STOPPED" });
    renderPlanner();
    expect(await screen.findByRole("heading", { name: "Rice bowl", level: 4 })).toBeVisible();
    expect(await screen.findByRole("alert")).toHaveTextContent("Meal planning paused");
    expect(screen.getByRole("heading", { name: "Rice bowl", level: 4 })).toBeVisible();
    expect(screen.getByRole("button", { name: /Plan the week|Complete the week/ })).toBeEnabled();
  });

  test("restarting a cancelled queue uses a new request even when no meals were generated", async () => {
    const queued = { id: "job", planId: "plan-1", status: "QUEUED" as const, completed: 0, total: 2, error: null };
    vi.mocked(api.startWeekGeneration).mockImplementation(async (_plan, requestId) => ({ ...queued, id: requestId }));
    vi.mocked(api.cancelWeekGeneration).mockImplementation(async (_id, jobId) => ({ ...queued, id: jobId, status: "CANCELLED" }));
    renderPlanner();
    fireEvent.click(await screen.findByRole("button", { name: /Plan the week|Complete the week/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Stop after this meal" }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Plan the week|Complete the week/ })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /Plan the week|Complete the week/ }));
    await waitFor(() => expect(api.startWeekGeneration).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.startWeekGeneration).mock.calls[1][1]).not.toBe(vi.mocked(api.startWeekGeneration).mock.calls[0][1]);
  });

  test("retrying after a connection failure keeps the request id to avoid duplicate jobs", async () => {
    vi.mocked(api.startWeekGeneration).mockRejectedValueOnce(new Error("offline"))
      .mockImplementationOnce(async (_plan, requestId) => ({ id: requestId, planId: "plan-1", status: "QUEUED", completed: 0, total: 2, error: null }));
    renderPlanner();
    fireEvent.click(await screen.findByRole("button", { name: /Plan the week|Complete the week/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Your saved meals are safe");
    await waitFor(() => expect(screen.getByRole("button", { name: /Plan the week|Complete the week/ })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: /Plan the week|Complete the week/ }));
    await waitFor(() => expect(api.startWeekGeneration).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.startWeekGeneration).mock.calls[1][1]).toBe(vi.mocked(api.startWeekGeneration).mock.calls[0][1]);
  });

  test("cancellation failures are visible and allow another stop attempt", async () => {
    vi.mocked(api.getWeekGeneration).mockResolvedValue({ id: "job", planId: "plan-1", status: "RUNNING", completed: 0, total: 2, error: null });
    vi.mocked(api.cancelWeekGeneration).mockRejectedValueOnce(new Error("offline"));
    renderPlanner();
    fireEvent.click(await screen.findByRole("button", { name: "Stop after this meal" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Your saved meals are safe");
    await waitFor(() => expect(screen.getByRole("button", { name: "Stop after this meal" })).toBeEnabled());
    expect(screen.getByText("Planning meals: 0/2")).toBeVisible();
  });

  test("switching plans does not reuse a generation request or leave settings open", async () => {
    const second = fixture(); second.id = "plan-2"; second.plan.settings.requestId = "plan-2";
    vi.mocked(api.getMealPlan).mockImplementation(async id => id === second.id ? second : fixture());
    vi.mocked(api.listMealPlans).mockResolvedValue([fixture(), second].map(p => ({
      id: p.id, version: p.version, startDate: p.plan.settings.startDate, dayCount: 1,
      status: "DRAFT", plannedSlots: 0, totalSlots: 2,
    })));
    vi.mocked(api.startWeekGeneration).mockImplementation(async (plan, requestId) => ({
      id: requestId, planId: plan.id, status: "COMPLETED", completed: 0, total: 0, error: null,
    }));
    renderPlanner();
    fireEvent.click(await screen.findByRole("button", { name: /Plan the week|Complete the week/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Plan the week|Complete the week/ })).toBeEnabled());
    planOptions();
    fireEvent.click(screen.getByRole("button", { name: "Planner settings" }));
    expect(await screen.findByRole("button", { name: "Save planner settings" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    planOptions();
    fireEvent.click(screen.getByRole("button", { name: "Saved meal plans" }));
    fireEvent.click(screen.getAllByRole("button", { name: /2026-10-29 · 0\/2 · Draft/ })[1]);
    const generate = await screen.findByRole("button", { name: /Plan the week|Complete the week/ });
    expect(screen.queryByRole("button", { name: "Save planner settings" })).not.toBeInTheDocument();
    fireEvent.click(generate);
    await waitFor(() => expect(api.startWeekGeneration).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.startWeekGeneration).mock.calls[1][0].id).toBe("plan-2");
    expect(vi.mocked(api.startWeekGeneration).mock.calls[1][1]).not.toBe(vi.mocked(api.startWeekGeneration).mock.calls[0][1]);
  });

  test("removing a loyalty card clears selected offers that may require it", async () => {
    const settings = fixture().plan.settings;
    settings.shopping = { shoppingDate: api.localDateInput(), maxStores: 1, loyaltyStores: ["LIDL"],
      selectedOffers: ["coupon-offer"], confirmedCouponOffers: ["coupon-offer"], allowRepeats: false };
    const onCreate = vi.fn();
    render(<MemoryRouter><LanguageProvider initialLocale="en"><MealPlanForm initialSettings={settings} busy={false} onCreate={onCreate} /></LanguageProvider></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole("button", { name: "Save planner settings" })).toBeEnabled());
    fireEvent.click(screen.getByText("Customize"));
    fireEvent.click(screen.getByText("Shopping", { selector: "summary" }));
    fireEvent.click(screen.getByLabelText("Lidl Plus"));
    fireEvent.submit(screen.getByRole("button", { name: "Save planner settings" }).closest("form")!);
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ shopping: expect.objectContaining({
      loyaltyStores: [], confirmedCouponOffers: [], selectedOffers: [],
    }) }));
  });

  test("adding another loyalty card preserves already confirmed offers", async () => {
    const settings = fixture().plan.settings;
    settings.shopping = { shoppingDate: api.localDateInput(), maxStores: 1, loyaltyStores: ["LIDL"],
      selectedOffers: ["coupon-offer"], confirmedCouponOffers: ["coupon-offer"], allowRepeats: false };
    const onCreate = vi.fn();
    render(<MemoryRouter><LanguageProvider initialLocale="en"><MealPlanForm initialSettings={settings} busy={false} onCreate={onCreate} /></LanguageProvider></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole("button", { name: "Save planner settings" })).toBeEnabled());
    fireEvent.click(screen.getByText("Customize"));
    fireEvent.click(screen.getByText("Shopping", { selector: "summary" }));
    fireEvent.click(screen.getByLabelText("Moja Biedronka"));
    fireEvent.submit(screen.getByRole("button", { name: "Save planner settings" }).closest("form")!);
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ shopping: expect.objectContaining({
      loyaltyStores: ["LIDL", "BIEDRONKA"], confirmedCouponOffers: ["coupon-offer"], selectedOffers: ["coupon-offer"],
    }) }));
  });

  test("practical plans allow shopping beyond the promotions window", async () => {
    render(<MemoryRouter><LanguageProvider initialLocale="en"><MealPlanForm busy={false} onCreate={vi.fn()} /></LanguageProvider></MemoryRouter>);
    await waitFor(() => expect(screen.getByRole("button", { name: "Plan the week" })).toBeEnabled());
    const later = new Date(); later.setDate(later.getDate() + 14);
    const start = new Date(later.getTime() - later.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: start } });
    expect(screen.getByLabelText("Shopping date")).toHaveAttribute("max", start);
    expect(screen.getByLabelText("Start date")).toHaveAttribute("min", api.localDateInput());
  });

  test("settings remain submittable after a saved week has started", async () => {
    const settings = fixture().plan.settings;
    settings.startDate = api.localDateInput(-1);
    settings.shopping = { shoppingDate: settings.startDate, maxStores: 1, loyaltyStores: [],
      selectedOffers: [], confirmedCouponOffers: [], allowRepeats: false };
    const onCreate = vi.fn();
    render(<MemoryRouter><LanguageProvider initialLocale="en"><MealPlanForm initialSettings={settings} busy={false} onCreate={onCreate} /></LanguageProvider></MemoryRouter>);
    const save = screen.getByRole("button", { name: "Save planner settings" });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(screen.getByText("Customize"));
    fireEvent.click(screen.getByText("Shopping", { selector: "summary" }));
    fireEvent.change(screen.getByLabelText("Budget for this plan (PLN)"), { target: { value: "100" } });
    expect(save.closest("form")!.checkValidity()).toBe(true);
    fireEvent.click(save);
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ budget: 100,
      shopping: expect.objectContaining({ shoppingDate: settings.startDate }) }));
  });

  test("older plans without a shopping date do not invent one after the week starts", async () => {
    const settings = fixture().plan.settings;
    settings.startDate = api.localDateInput(-1);
    const onCreate = vi.fn();
    render(<MemoryRouter><LanguageProvider initialLocale="en"><MealPlanForm initialSettings={settings} busy={false} onCreate={onCreate} /></LanguageProvider></MemoryRouter>);
    const save = screen.getByRole("button", { name: "Save planner settings" });
    await waitFor(() => expect(save).toBeEnabled());
    expect(save.closest("form")!.checkValidity()).toBe(true);
    fireEvent.click(save);
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({
      shopping: expect.objectContaining({ shoppingDate: null }) }));
  });

  test("locked meals cannot be swapped or have their portions changed", async () => {
    const locked = fixture(); locked.plan.slots[0].recipe = recipe; locked.plan.slots[0].locked = true;
    vi.mocked(api.getMealPlan).mockResolvedValue(locked);
    renderPlanner();
    await screen.findByRole("button", { name: "Rice bowl" });
    mealOptions();
    expect(screen.getByRole("button", { name: "Swap" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Servings and planning" }));
    expect(screen.getByRole("button", { name: "Increase servings" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Allow replanning" })).toBeEnabled();
  });

  test("a legacy shopping replacement link selects and focuses a meal on another day", async () => {
    const accepted = fixture();
    accepted.plan.status = "ACCEPTED";
    accepted.plan.settings.dayCount = 2;
    accepted.plan.slots[0].recipe = recipe;
    accepted.plan.slots[1] = { ...accepted.plan.slots[1], date: "2026-10-30", recipe: { ...recipe, name: "Friday rice" } };
    accepted.plan.shopping = { calculatedAt: "2026-10-29T10:00:00Z", checkedKeys: [],
      items: [{ key: "rice-key", name: "rice", amount: 200, unit: "g", usedFromFridge: 0, slotIds: ["slot-1"], needsReview: false }] };
    vi.mocked(api.getMealPlan).mockResolvedValue(accepted);
    const router = createMemoryRouter([{ path: "/MealPlanner", element: <MealPlanner /> }, { path: "/ShoppingList", element: <ShoppingVisitDock manual={<p>Manual extras</p>} /> }], { initialEntries: ["/MealPlanner?plan=plan-1&view=shopping"] });
    render(<LanguageProvider initialLocale="en"><RouterProvider router={router} /></LanguageProvider>);
    fireEvent.click(await screen.findByText("Product details"));
    fireEvent.click(screen.getByText("Product unavailable or price different?"));
    fireEvent.click(screen.getByRole("button", { name: "Open the meal to choose an alternative" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Friday rice" })).toHaveFocus());
    expect(router.state.location.hash).toBe("#meal-slot-slot-1");
    expect(within(screen.getByRole("navigation", { name: "Days of the plan" })).getByRole("button", { name: "Friday, October 30" })).toHaveAttribute("aria-current", "date");
    expect(screen.getByRole("heading", { name: "Friday, October 30" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Rice bowl" })).not.toBeInTheDocument();
  });

  test("accepted checklist is editable only on the shopping page and sends the current version", async () => {
    const accepted = fixture(); accepted.version = 7; accepted.plan.status = "ACCEPTED";
    accepted.plan.slots[0].recipe = recipe;
    accepted.plan.shopping = { calculatedAt: "2026-10-29T10:00:00Z", checkedKeys: [],
      items: [{ key: "rice-key", name: "rice", amount: 200, unit: "g", usedFromFridge: 400, slotIds: ["slot-0"], needsReview: false }] };
    vi.mocked(api.getMealPlan).mockResolvedValue(accepted);
    vi.mocked(api.checkPlanShopping).mockResolvedValue({ ...accepted, version: 8 });
    renderPlanner();
    fireEvent.click(await screen.findByRole("button", { name: "Go to shopping" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "rice" }));
    expect(api.checkPlanShopping).toHaveBeenCalledWith(expect.objectContaining({ version: 7 }), "rice-key", true);
    fireEvent.click(screen.getByRole("button",{name:"List options"}));
    expect(screen.getByRole("link", { name: "Back to meal plan" })).toHaveAttribute("href", "/MealPlanner?plan=plan-1");
  });
});

describe("Simplified planner navigation and safeguards", () => {
  const summary = (id: string, startDate: string, dayCount = 7): api.PlanSummary => ({ id, startDate, dayCount, version: 0, status: "DRAFT", plannedSlots: 1, totalSlots: 14 });

  test("chooses the newest current plan, nearest future plan, then newest saved plan", () => {
    const list = [summary("new-future", "2026-12-01"), summary("current-new", "2026-11-05"), summary("current-old", "2026-11-02"), summary("near-future", "2026-11-10")];
    expect(api.preferredMealPlan(list, "2026-11-06")?.id).toBe("current-new");
    expect(api.preferredMealPlan([list[0], list[3], summary("same-start-older", "2026-11-10")], "2026-11-06")?.id).toBe("near-future");
    expect(api.preferredMealPlan(list, "2027-01-01")?.id).toBe("new-future");
    expect(api.preferredMealPlan([summary("month-boundary", "2026-10-31")], "2026-11-06")?.id).toBe("month-boundary");
    expect(api.preferredMealPlan([], "2026-11-06")).toBeUndefined();
  });

  test("ordinary entry opens a saved week but the explicit new-plan path stays separate", async () => {
    vi.mocked(api.listMealPlans).mockResolvedValue([summary("plan-1", api.localDateInput())]);
    const first = renderPlanner("/MealPlanner");
    await screen.findByRole("navigation", { name: "Days of the plan" });
    expect(await screen.findByRole("button", { name: "Plan the week" })).toBeVisible();
    await waitFor(() => expect(api.getMealPlan).toHaveBeenCalledWith("plan-1"));
    first.unmount(); vi.mocked(api.getMealPlan).mockClear();
    renderPlanner("/MealPlanner?new=1");
    expect(await screen.findByRole("heading", { name: "Current promotions" })).toBeVisible();
    await waitFor(() => expect(screen.getByRole("button", { name: "Plan without promotions" })).toBeEnabled());
    expect(api.getMealPlan).not.toHaveBeenCalled();
  });

  test("reports a failed Lidl import when starting a new plan", async () => {
    vi.mocked(getOffers).mockResolvedValueOnce({ offers: [], sourceStatus: "LIVE_LEAFLET_FETCH_FAILED" });
    renderPlanner("/MealPlanner?new=1");
    expect(await screen.findByText("Offers unavailable. You can still plan your week.")).toBeVisible();
    expect(screen.queryByText("No current verified offers. You can still plan your week.")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "Plan without promotions" })).toBeEnabled());
  });

  test("an explicit plan link wins even when the new flag or another current plan exists", async () => {
    vi.mocked(api.listMealPlans).mockResolvedValue([summary("other-plan", api.localDateInput())]);
    renderPlanner("/MealPlanner?plan=plan-1&new=1");
    await screen.findByRole("button", { name: "Plan the week" });
    await waitFor(() => expect(api.getMealPlan).toHaveBeenCalledWith("plan-1"));
    expect(api.getMealPlan).not.toHaveBeenCalledWith("other-plan");
  });

  test("shopping only accepts a partial plan after a conscious click, using its current version", async () => {
    const partial = fixture(); partial.version = 5; partial.plan.slots[0].recipe = recipe;
    vi.mocked(api.getMealPlan).mockResolvedValue(partial);
    vi.mocked(api.acceptMealPlan).mockResolvedValue({ ...partial, version: 6, plan: { ...partial.plan, status: "ACCEPTED", shopping: { calculatedAt: new Date().toISOString(), checkedKeys: [], items: [] } } });
    renderPlanner();
    fireEvent.click(await screen.findByRole("button", { name: "Go to shopping" }));
    expect(api.acceptMealPlan).not.toHaveBeenCalled();
    expect(api.startWeekGeneration).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Accept plan and create shopping list" }));
    await waitFor(() => expect(api.acceptMealPlan).toHaveBeenCalledWith(expect.objectContaining({ version: 5 })));
    expect(await screen.findByRole("button", { name: "Recalculate from fridge" })).toBeVisible();
  });

  test("recipe drafts survive panel closure and cancelling navigation to shopping", async () => {
    const partial = fixture(); partial.plan.slots[0].recipe = recipe; partial.plan.slots[1].recipe = { ...recipe, name: "Soup" };
    vi.mocked(api.getMealPlan).mockResolvedValue(partial);
    renderPlanner();
    await screen.findByRole("heading", { name: "Rice bowl", level: 4 });
    mealOptions(); fireEvent.click(screen.getByRole("button", { name: "Edit recipe" }));
    fireEvent.change(screen.getByLabelText("Recipe name"), { target: { value: "Unfinished correction" } });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    fireEvent.click(screen.getByRole("button", { name: "Soup" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(screen.getByRole("button", { name: "Go to shopping" }));
    expect(confirm).toHaveBeenCalledWith("Discard unfinished changes?");
    confirm.mockRestore();
    mealOptions(); fireEvent.click(screen.getByRole("button", { name: "Edit recipe" }));
    expect(screen.getByLabelText("Recipe name")).toHaveValue("Unfinished correction");
    expect(api.applyRevision).not.toHaveBeenCalled();
  });

  test("a conflict loads the latest version and keeps the saved recipe", async () => {
    const partial = fixture(); partial.version = 5; partial.plan.slots[0].recipe = recipe;
    vi.mocked(api.getMealPlan).mockResolvedValue(partial);
    vi.mocked(api.startWeekGeneration).mockRejectedValue({ status: 409 });
    renderPlanner();
    fireEvent.click(await screen.findByRole("button", { name: "Complete the week" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("latest saved version");
    expect(screen.getByRole("heading", { name: "Rice bowl", level: 4 })).toBeVisible();
    expect(api.generatePlanSlot).not.toHaveBeenCalled();
  });

  test("a declined discard keeps the unfinished recipe on the current plan", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const partial = fixture(); partial.plan.slots[0].recipe = recipe;
    vi.mocked(api.getMealPlan).mockResolvedValue(partial);
    renderPlanner();
    await screen.findByRole("heading", { name: "Rice bowl", level: 4 });
    mealOptions(); fireEvent.click(screen.getByRole("button", { name: "Edit recipe" }));
    fireEvent.change(screen.getByLabelText("Recipe name"), { target: { value: "Keep my draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    planOptions(); fireEvent.click(screen.getByRole("button", { name: "New plan" }));
    expect(window.confirm).toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Rice bowl", level: 4 })).toBeVisible();
    mealOptions(); fireEvent.click(screen.getByRole("button", { name: "Edit recipe" }));
    expect(screen.getByLabelText("Recipe name")).toHaveValue("Keep my draft");
  });
});

test("an entirely skipped week stays empty and can restore a meal from its menu", async () => {
  const empty = fixture(); empty.plan.slots.forEach(slot => { slot.skipped = true; });
  const restored = structuredClone(empty); restored.version++; restored.plan.slots[0].skipped = false;
  vi.mocked(api.getMealPlan).mockResolvedValue(empty);
  vi.mocked(api.changePlanSlot).mockResolvedValue(restored);
  renderPlanner();
  await screen.findAllByRole("button", { name: "Meal options" });
  expect(screen.queryByRole("button", { name: "Plan the week" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Go to shopping" })).not.toBeInTheDocument();
  mealOptions(); fireEvent.click(screen.getByRole("button", { name: "Restore meal" }));
  expect(api.changePlanSlot).toHaveBeenCalledWith(expect.objectContaining({ version: 0 }), "slot-0", "RESTORE", undefined);
  expect(await screen.findByRole("button", { name: "+ Add meal" })).toBeVisible();
});

test("settings keep their draft and show save errors inside the panel", async () => {
  vi.mocked(api.updatePlanSettings).mockRejectedValueOnce(new Error("offline"));
  const settingsPlan = fixture();
  // Use current dates so browser form validation allows the request.
  settingsPlan.plan.settings.startDate = api.localDateInput();
  settingsPlan.plan.settings.shopping = { shoppingDate: api.localDateInput(), maxStores: 1, loyaltyStores: [], confirmedCouponOffers: [], selectedOffers: [], allowRepeats: false };
  vi.mocked(api.getMealPlan).mockResolvedValue(settingsPlan);
  renderPlanner();
  await screen.findByRole("button", { name: "Plan the week" });
  planOptions(); fireEvent.click(screen.getByRole("button", { name: "Planner settings" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Save planner settings" })).toBeEnabled());
  fireEvent.click(screen.getByText("Customize"));
  fireEvent.click(screen.getByText("Shopping", { selector: "summary" }));
  fireEvent.change(screen.getByLabelText("Budget for this plan (PLN)"), { target: { value: "125" } });
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  planOptions(); fireEvent.click(screen.getByRole("button", { name: "Planner settings" }));
  expect(screen.getByLabelText("Budget for this plan (PLN)")).toHaveValue(125);
  fireEvent.click(screen.getByRole("button", { name: "Save planner settings" }));
  await waitFor(() => expect(api.updatePlanSettings).toHaveBeenCalledOnce());
  const panel = screen.getByRole("dialog", { name: "Planner settings" });
  await waitFor(() => expect(panel.querySelector('[role="alert"]')).toHaveTextContent("Your saved meals are safe"));
  expect(screen.getByLabelText("Budget for this plan (PLN)")).toHaveValue(125);
});

const renderForm = (props: Partial<React.ComponentProps<typeof MealPlanForm>> = {}) => {
 const onCreate = vi.fn();
 render(<MemoryRouter><LanguageProvider initialLocale="en"><MealPlanForm busy={false} onCreate={onCreate} {...props}/></LanguageProvider></MemoryRouter>);
 return onCreate;
};
const waitForForm = () => waitFor(() => expect(screen.getByRole('button',{name:/Plan the week|Save planner settings/})).toBeEnabled());

test('new plan keeps cooking time visible and optional drafts intact above its final action', async () => {
 const create=renderForm(); await waitForForm();
 const customize=screen.getByText('Customize');
 expect(screen.getByRole('button',{name:'Plan the week'}).compareDocumentPosition(customize)&Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
 fireEvent.click(customize);
 const cooking=screen.getByText('Cooking',{selector:'summary'});
 const shopping=screen.getByText('Shopping',{selector:'summary'});
 expect(screen.getByLabelText('Maximum minutes per meal')).toBeVisible();
 expect(screen.getByLabelText('Budget for this plan (PLN)')).not.toBeVisible();
 fireEvent.click(cooking);
 fireEvent.change(screen.getByLabelText('Maximum minutes per meal'),{target:{value:'25'}});
 fireEvent.click(shopping);
 fireEvent.change(screen.getByLabelText('Budget for this plan (PLN)'),{target:{value:'150'}});
 fireEvent.click(cooking);
 expect(screen.getByLabelText('Maximum minutes per meal')).toBeVisible();
 expect(screen.getByLabelText('Budget for this plan (PLN)')).toBeVisible();
 fireEvent.click(customize); fireEvent.click(customize); fireEvent.click(cooking);
 expect(screen.getByLabelText('Maximum minutes per meal')).toHaveValue(25);
 expect(screen.getByLabelText('Budget for this plan (PLN)')).toHaveValue(150);
 fireEvent.click(screen.getByRole('button',{name:'Plan the week'}));
 expect(create).toHaveBeenCalledWith(expect.objectContaining({maxMinutes:25,budget:150}));
});

test('validation reveals only the optional section containing the invalid field', async () => {
 renderForm(); await waitForForm();
 const budget=screen.getByLabelText('Budget for this plan (PLN)');
 expect(budget).not.toBeVisible();
 fireEvent.invalid(budget);
 expect(budget).toBeVisible();
 expect(screen.getByRole('region', {name:'Cooking', hidden:true})).not.toBeVisible();
 expect(screen.getByText('Choose a day to adjust its meals.')).not.toBeVisible();
});

test('obsolete offers-ready storage cannot set the mode, start date or shopping date', async () => {
 localStorage.setItem('recipeai-offers-ready',api.localDateInput(5));
 const create=renderForm(); await waitForForm(); fireEvent.click(screen.getByRole('button',{name:'Plan the week'}));
 expect(create).toHaveBeenCalledWith(expect.objectContaining({planningMode:'PRACTICAL',startDate:api.localDateInput(),shopping:expect.objectContaining({shoppingDate:api.localDateInput()})}));
 expect(getOffers).not.toHaveBeenCalled();
});

test.each(['PRACTICAL','PROMOTIONS_FIRST'] as const)('conscious %s preferences keep stores and the explicit next-week start', async planningMode => {
 const settings={...fixture().plan.settings,cyclePreferences:true,planningMode,shopping:{shoppingDate:api.localDateInput(-5),maxStores:2,loyaltyStores:['LIDL'] as const,selectedOffers:[],confirmedCouponOffers:[],allowRepeats:true}};
 vi.mocked(api.getShoppingPreferences).mockResolvedValue({...settings,shopping:{...settings.shopping,loyaltyStores:['LIDL']}});
 localStorage.setItem('recipeai-offers-ready',api.localDateInput(2));
 const create=renderForm({startDateHint:api.localDateInput(7)}); await waitForForm();
 fireEvent.click(screen.getByRole('button',{name:'Plan the week'}));
 expect(create).toHaveBeenCalledWith(expect.objectContaining({planningMode,startDate:api.localDateInput(7),stores:['LIDL','BIEDRONKA'],shopping:expect.objectContaining({maxStores:2,allowRepeats:true,shoppingDate:api.localDateInput()})}));
});

test('a durable form intent restores all week-specific inputs before account preferences', async () => {
 const settings={...fixture().plan.settings,startDate:api.localDateInput(4),planningMode:'PROMOTIONS_FIRST',priorityFridgeIds:[12],weekExceptions:[{date:api.localDateInput(4),mealType:'LUNCH',skipped:true,maxMinutes:null}],shopping:{shoppingDate:api.localDateInput(3),maxStores:2,loyaltyStores:['LIDL'],selectedOffers:['offer'],confirmedCouponOffers:['offer'],allowRepeats:true}};
 localStorage.setItem('recipeai-cycle-intent:form:current',JSON.stringify({requestId:'durable',body:settings}));
 const create=renderForm({startDateHint:api.localDateInput(7)}); await waitForForm();
 fireEvent.click(screen.getByRole('button',{name:'Plan the week'}));
 expect(api.getShoppingPreferences).not.toHaveBeenCalled();
 expect(create).toHaveBeenCalledWith(expect.objectContaining({...settings,requestId:'durable'}));
});

test('editing a plan takes priority over any pending form and old promotion defaults', async () => {
 localStorage.setItem('recipeai-cycle-intent:form:current',JSON.stringify({body:{...fixture().plan.settings,planningMode:'PROMOTIONS_FIRST'}}));
 const settings={...fixture().plan.settings,planningMode:'PRACTICAL' as const,startDate:api.localDateInput(2),shopping:{shoppingDate:api.localDateInput(1),maxStores:2,loyaltyStores:[],selectedOffers:[],confirmedCouponOffers:[],allowRepeats:true}};
 const create=renderForm({initialSettings:settings}); await waitForForm();
 fireEvent.click(screen.getByRole('button',{name:'Save planner settings'}));
 expect(create).toHaveBeenCalledWith(expect.objectContaining(settings));
});

test('priority fridge choices submit unknown quantities without editing or deleting stocks', async () => {
 fridgeState.items=[{id:12,name:'Milk',unit:'ml',amount:0,quantityAccuracy:'UNKNOWN',expirationDate:null}];
 const create=renderForm(); await waitForForm(); fireEvent.click(screen.getByText('Customize'));
 fireEvent.click(screen.getByText('Fridge supplies'));
 fireEvent.click(screen.getByRole('checkbox',{name:/Milk.*Check at home/}));
 expect(screen.queryByLabelText('Amount Milk')).not.toBeInTheDocument();
 expect(screen.queryByRole('button',{name:'No longer available'})).not.toBeInTheDocument();
 expect(screen.getByRole('link',{name:'Edit fridge supplies'})).toHaveAttribute('href','/Fridge');
 fireEvent.click(screen.getByRole('button',{name:'Plan the week'}));
 expect(create).toHaveBeenCalledWith(expect.objectContaining({priorityFridgeIds:[12]}));
 expect(fridgeState.update).not.toHaveBeenCalled(); expect(fridgeState.remove).not.toHaveBeenCalled();
});

test('no store cannot be submitted, including a direct submit event', async () => {
 const create=renderForm(); await waitForForm(); fireEvent.click(screen.getByText('Customize'));
 fireEvent.click(screen.getByText('Shopping',{selector:'summary'}));
 fireEvent.click(screen.getByRole('button',{name:'Compare stores and split shopping'}));
 fireEvent.click(screen.getByRole('checkbox',{name:'Lidl'}));
 const button=screen.getByRole('button',{name:'Plan the week'}); expect(button).toBeDisabled();
 fireEvent.submit(button.closest('form')!); expect(create).not.toHaveBeenCalled();
});

test('collapsing manual offer selection keeps selections and coupons but changing mode clears them', async () => {
 const settings={...fixture().plan.settings,planningMode:'PROMOTIONS_FIRST' as const,startDate:api.localDateInput(),shopping:{shoppingDate:api.localDateInput(),maxStores:1,loyaltyStores:['LIDL' as const],selectedOffers:['offer'],confirmedCouponOffers:['offer'],allowRepeats:false}};
 const create=renderForm({initialSettings:settings}); await waitForForm(); fireEvent.click(screen.getByText('Customize'));
 fireEvent.click(screen.getByText('Offers for this week (optional)')); fireEvent.click(screen.getByText('Offers for this week (optional)'));
 fireEvent.click(screen.getByRole('button',{name:'Save planner settings'}));
 expect(create).toHaveBeenLastCalledWith(expect.objectContaining({shopping:expect.objectContaining({selectedOffers:['offer'],confirmedCouponOffers:['offer']})}));
 fireEvent.change(screen.getByLabelText('Planning style'),{target:{value:'PRACTICAL'}});
 expect(screen.queryByText('Offers for this week (optional)')).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Save planner settings'}));
 expect(create).toHaveBeenLastCalledWith(expect.objectContaining({shopping:expect.objectContaining({selectedOffers:[],confirmedCouponOffers:[]})}));
});

test('leaving the new plan respects the unsaved-change guard', async () => {
 vi.spyOn(window,'confirm').mockReturnValue(false);
 const router=createMemoryRouter([{path:'/MealPlanner',element:<><Link to="/Fridge">Open fridge</Link><MealPlanner/></>},{path:'/Fridge',element:<p>Fridge route</p>}],{initialEntries:['/MealPlanner?new=1']});
 render(<LanguageProvider initialLocale="en"><RouterProvider router={router}/></LanguageProvider>);
 await waitFor(() => expect(screen.getByRole('button',{name:'Plan without promotions'})).toBeEnabled());
 fireEvent.click(screen.getByText('Plan settings',{selector:'summary',exact:false}));
 fireEvent.change(screen.getByLabelText('People'),{target:{value:'3'}});
 fireEvent.click(screen.getByRole('link',{name:'Open fridge'}));
 await waitFor(()=>expect(window.confirm).toHaveBeenCalled());
 expect(router.state.location.pathname).toBe('/MealPlanner'); expect(screen.getByLabelText('People')).toHaveValue(3);
});

test('historical shopping links redirect to the standalone page and preserve plan and visit', async()=>{
 const router=createMemoryRouter([{path:'/MealPlanner',element:<MealPlanner/>},{path:'/ShoppingList',element:<p>Standalone shopping</p>}],{initialEntries:['/MealPlanner?plan=plan-1&view=shopping&trip=visit-1']});
 render(<LanguageProvider initialLocale="en"><RouterProvider router={router}/></LanguageProvider>);
 await screen.findByText('Standalone shopping');
 expect(router.state.location.pathname).toBe('/ShoppingList');
 expect(new URLSearchParams(router.state.location.search).get('plan')).toBe('plan-1');
 expect(new URLSearchParams(router.state.location.search).get('trip')).toBe('visit-1');
 expect(new URLSearchParams(router.state.location.search).has('view')).toBe(false);
 expect(api.acceptMealPlan).not.toHaveBeenCalled();
});
