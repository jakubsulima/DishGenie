import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { LanguageProvider } from "../src/context/languageContext";
import MealPlanningStatus from "../src/components/MealPlanningStatus";
import CookingConfirmation from "../src/components/CookingConfirmation";
import PortionManager from "../src/components/PortionManager";
import type { GenerationProgress, MealPlan } from "../src/lib/mealPlans";
import type { CookPreview, CookingBatch } from "../src/lib/weekCycle";

const recipe = { name: "Rice bowl", description: "Dinner", timeToPrepare: "20 min", servings: 2, ingredients: [{ name: "rice", amount: 300, unit: "g" }], instructions: ["Cook."] };
const slot = { id: "slot", date: "2026-11-13", mealType: "LUNCH" as const, servings: 2, locked: false, skipped: false, recipe, generationId: null, generationStatus: null, generationStartedAt: null };
const batch: CookingBatch = { id: "batch", recipe, cookingDate: slot.date, portions: 2, status: "COOKED", allocations: [{ slotId: slot.id, portions: 2, eatenPortions: 0, status: "PLANNED" }], inventoryOperationId: "operation", inventoryReview: false, storage: null };
const plan: MealPlan = { id: "plan", version: 2, createdAt: "2026-11-13T10:00:00Z", plan: { schemaVersion: 4, status: "DRAFT", settings: { requestId: "plan", startDate: slot.date, dayCount: 1, servings: 2, mealTypes: ["LUNCH"], stores: ["LIDL"], budget: null, locale: "pl", maxMinutes: 45 }, slots: [slot], shopping: null, cycle: { exceptions: [], priorityFridgeIds: [], inventoryReview: false, batches: [batch] } } };
const preview: CookPreview = { batchId: batch.id, version: 2, inventoryFingerprint: "stock-v2", portions: 2, allocations: batch.allocations, changes: [{ name: "rice", amount: 300, unit: "g", fridgeItemId: 7 }], uncovered: { calculatedAt: "", items: [], checkedKeys: [] } };
const language = (children: React.ReactNode) => <LanguageProvider initialLocale="en">{children}</LanguageProvider>;

test("generation has one progress panel and only a stop action while running", () => {
  const resume = vi.fn(), stop = vi.fn();
  const job: GenerationProgress = { id: "job", planId: "plan", status: "RUNNING", completed: 2, total: 7, error: null };
  const { rerender } = render(language(<MealPlanningStatus job={job} planned={2} remaining={5} busy={false} onResume={resume} onStop={stop} />));
  expect(screen.getByRole("progressbar")).toHaveAttribute("value", "2");
  expect(screen.getByRole("progressbar")).toHaveAttribute("max", "7");
  expect(screen.queryByRole("button", { name: "Complete the week" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Stop after this meal" }));
  expect(stop).toHaveBeenCalledOnce(); expect(resume).not.toHaveBeenCalled();
  rerender(language(<MealPlanningStatus job={{ ...job, status: "CANCELLED" }} planned={2} remaining={5} busy={false} onResume={resume} onStop={stop} />));
  fireEvent.click(screen.getByRole("button", { name: "Complete the week" }));
  expect(resume).toHaveBeenCalledOnce();
  rerender(language(<MealPlanningStatus job={{ ...job, status: "COMPLETED" }} planned={7} remaining={0} busy={false} onResume={resume} onStop={stop} />));
  expect(screen.queryByRole("region", { name: "Meal planning" })).not.toBeInTheDocument();
});

test("a generation limit explains the pause without permanently blocking a later retry", () => {
  render(language(<MealPlanningStatus job={{ id: "job", planId: "plan", status: "FAILED", completed: 2, total: 7, error: "AI_LIMIT_REACHED" }} planned={2} remaining={5} busy={false} onResume={vi.fn()} onStop={vi.fn()} />));
  expect(screen.getByText("Recipe limit reached. Try again later.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Complete the week" })).toBeEnabled();
});

test("a failed generation request shares the job panel and produces one alert", () => {
  render(language(<MealPlanningStatus job={{id:'job',planId:'plan',status:'FAILED',completed:2,total:7,error:null}} failure="Could not resume. Try again." planned={2} remaining={5} busy={false} onResume={vi.fn()} onStop={vi.fn()}/>));
  expect(screen.getAllByRole('region',{name:'Meal planning'})).toHaveLength(1);
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(screen.getByRole('alert')).toHaveTextContent('Could not resume. Try again.');
});

test("typing a cooking amount needs one explicit fresh preview before saving", () => {
  const update = vi.fn(), confirm = vi.fn();
  const view = (value: CookPreview) => language(<CookingConfirmation plan={plan} preview={value} busy={false} error="" onClose={vi.fn()} onUpdatePortions={update} onConfirm={confirm} />);
  const { rerender } = render(view(preview));
  fireEvent.change(screen.getByRole("spinbutton", { name: "Prepared portions" }), { target: { value: "4" } });
  expect(update).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Confirm cooking" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Update cooking preview" }));
  expect(update).toHaveBeenCalledExactlyOnceWith(4);
  rerender(view({ ...preview, portions: 4 }));
  expect(screen.getByRole("button", { name: "Confirm cooking" })).toBeEnabled();
  expect(screen.getByText("Extra portions available for another meal: 2")).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox", { name: "Update fridge quantities" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm cooking" }));
  expect(confirm).toHaveBeenCalledExactlyOnceWith(false);
  expect(screen.queryByLabelText("Item name")).not.toBeInTheDocument();
});

test("invalid and stale cooking previews cannot be confirmed", () => {
  const update = vi.fn(), confirm = vi.fn();
  render(language(<CookingConfirmation plan={plan} preview={preview} busy={false} error="Fridge changed" onClose={vi.fn()} onUpdatePortions={update} onConfirm={confirm} />));
  expect(screen.getByRole("button", { name: "Confirm cooking" })).toBeDisabled();
  fireEvent.change(screen.getByRole("spinbutton", { name: "Prepared portions" }), { target: { value: "1.5" } });
  expect(screen.getByRole("button", { name: "Update cooking preview" })).toBeDisabled();
  expect(confirm).not.toHaveBeenCalled(); expect(update).not.toHaveBeenCalled();
});

test("storage selection is previewed explicitly and undo has a separate confirmation", () => {
  const storage = vi.fn(), undo = vi.fn();
  render(language(<PortionManager slot={slot} batch={batch} busy={false} error="" onClose={vi.fn()} onStorage={storage} onRelease={vi.fn()} onUndo={undo} />));
  fireEvent.click(screen.getByRole("radio", { name: "Frozen" }));
  expect(storage).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Preview storage change" }));
  expect(storage).toHaveBeenCalledExactlyOnceWith("FROZEN");
  expect(screen.getByRole("button", { name: "Undo cooking" })).not.toBeVisible();
  fireEvent.click(screen.getByText("More portion actions"));
  fireEvent.click(screen.getByRole("button", { name: "Undo cooking" }));
  expect(undo).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Undo cooking" }));
  expect(undo).toHaveBeenCalledOnce();
});

test("partly eaten allocations show the remainder and cannot be released or undone", () => {
  const partial: CookingBatch = { ...batch, allocations: [{ ...batch.allocations[0], eatenPortions: 1 }] };
  render(language(<PortionManager slot={slot} batch={partial} busy={false} error="" onClose={vi.fn()} onStorage={vi.fn()} onRelease={vi.fn()} onUndo={vi.fn()} />));
  expect(screen.getByText("Remaining for this meal: 1 servings")).toBeVisible();
  fireEvent.click(screen.getByText("More portion actions"));
  expect(screen.getByRole("button", { name: "Release these portions" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Undo cooking" })).toBeDisabled();
});
