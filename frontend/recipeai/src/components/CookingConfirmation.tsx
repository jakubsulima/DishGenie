import { useState } from "react";
import { useLanguage } from "../context/languageContext";
import type { MealPlan } from "../lib/mealPlans";
import { planBatches, type CookPreview } from "../lib/weekCycle";
import PlannerDialog from "./PlannerDialog";

export default function CookingConfirmation({ plan, preview, busy, error, onClose, onUpdatePortions, onConfirm }: {
  plan: MealPlan; preview: CookPreview; busy: boolean; error: string;
  onClose: () => void; onUpdatePortions: (count: number) => void; onConfirm: (updateStock: boolean) => void;
}) {
  const { t, locale } = useLanguage();
  const [count, setCount] = useState(String(preview.portions));
  const [updateStock, setUpdateStock] = useState(true);
  const quantity = Number(count);
  const valid = Number.isInteger(quantity) && quantity >= 1 && quantity <= 1400;
  const changed = quantity !== preview.portions;
  const extraPortions = Math.max(0, preview.portions - preview.allocations.reduce((total, allocation) => total + allocation.portions, 0));
  const batch = planBatches(plan).find(item => item.id === preview.batchId);
  const needsReview = preview.uncovered.items.some(item => item.needsReview || item.amount === null || item.amount > 0);
  return <PlannerDialog sheet open title={t("Confirm cooking")} onClose={() => { if (!busy) onClose(); }} footer={
    <button type="button" className="min-h-11 w-full rounded-lg bg-primary px-4 py-3 font-semibold text-white disabled:opacity-40" disabled={busy || !valid || changed || Boolean(error)} onClick={() => onConfirm(updateStock)}>{t(busy ? "Saving..." : "Confirm cooking")}</button>
  }>
    <div className="space-y-5">
      <p className="font-semibold">{batch?.recipe.name}</p>
      <label className="block text-sm font-medium">{t("Prepared portions")}
        <input type="number" min={1} max={1400} step={1} value={count} disabled={busy} onChange={event => setCount(event.target.value)} className="mt-2 min-h-11 w-full rounded-lg border border-primary/20 p-3" />
      </label>
      {!valid && <p role="alert" className="text-sm text-red-700">{t("Enter a whole number from 1 to 1400.")}</p>}
      {(changed || error) && <button type="button" disabled={busy || !valid} onClick={() => onUpdatePortions(quantity)} className="min-h-11 rounded-lg border border-primary/20 px-3 py-2 text-sm font-semibold disabled:opacity-40">{t("Update cooking preview")}</button>}
      {!changed && <ul className="divide-y divide-primary/10 rounded-lg bg-secondary px-3">{preview.allocations.map(allocation => {
        const slot = plan.plan.slots.find(item => item.id === allocation.slotId);
        if (!slot) return null;
        return <li key={allocation.slotId} className="flex justify-between gap-3 py-3 text-sm">
          <span>{new Date(`${slot.date}T12:00:00`).toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" })} · {t(slot.mealType === "BREAKFAST" ? "Breakfast" : slot.mealType === "LUNCH" ? "Lunch" : "Dinner")}</span>
          <span className="shrink-0 font-semibold">{t("{count} servings", { count: allocation.portions })}</span>
        </li>;
      })}</ul>}
      {!changed && extraPortions > 0 && <p className="text-sm leading-relaxed text-primary/65">{t("Extra portions available for another meal: {count}", { count: extraPortions })}</p>}
      <label className="flex min-h-11 items-start gap-3 text-sm"><input type="checkbox" checked={updateStock} disabled={busy} onChange={event => setUpdateStock(event.target.checked)} className="mt-1 h-5 w-5 shrink-0" />{t("Update fridge quantities")}</label>
      <p className="text-sm leading-relaxed text-primary/65">{t(updateStock ? "Confirmed ingredients will be deducted once when you save cooking." : "Cooking will be saved. Check fridge quantities separately.")}</p>
      {updateStock && needsReview && <p className="rounded-lg bg-amber-50 p-3 text-sm">{t("Some quantities need checking. Only confirmed available stock will be deducted.")}</p>}
      <details><summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">{t("Ingredients used")}</summary>
        <ul className="divide-y divide-primary/10">{preview.changes.map(change => <li key={change.fridgeItemId} className="flex justify-between gap-3 py-3 text-sm"><span className="min-w-0 break-words">{change.name}</span><span className="shrink-0">{change.amount} {change.unit}</span></li>)}</ul>
        {!preview.changes.length && <p className="text-sm text-primary/65">{t("No confirmed stock to deduct.")}</p>}
      </details>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  </PlannerDialog>;
}
