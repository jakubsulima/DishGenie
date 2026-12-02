import { useId, useState } from "react";
import { useLanguage } from "../context/languageContext";
import type { PlanSlot } from "../lib/mealPlans";
import type { CookingBatch } from "../lib/weekCycle";
import PlannerDialog from "./PlannerDialog";

export default function PortionManager({ slot, batch, busy, error, onClose, onStorage, onRelease, onUndo }: {
  slot: PlanSlot; batch: CookingBatch; busy: boolean; error: string;
  onClose: () => void; onStorage: (storage: string) => void; onRelease: () => void; onUndo: () => void;
}) {
  const { t } = useLanguage();
  const storageId = useId();
  const [storage, setStorage] = useState(batch.storage ?? "");
  const [undo, setUndo] = useState(false);
  const allocation = batch.allocations.find(item => item.slotId === slot.id);
  const remaining = Math.max(0, (allocation?.portions ?? slot.servings) - (allocation?.eatenPortions ?? 0));
  const hasEaten = batch.allocations.some(item => item.status === "EATEN" || (item.eatenPortions ?? 0) > 0);
  const primary = "min-h-11 w-full rounded-lg bg-primary px-4 py-3 font-semibold text-white disabled:opacity-40";
  return <PlannerDialog sheet open title={t("Manage portions")} onClose={() => { if (!busy) onClose(); }} footer={
    undo ? <div className="space-y-2"><button type="button" disabled={busy || hasEaten} className={primary} onClick={onUndo}>{t("Undo cooking")}</button><button type="button" disabled={busy} className="min-h-11 w-full text-sm underline" onClick={() => setUndo(false)}>{t("Cancel")}</button></div>
      : <button type="button" disabled={busy || !storage || storage === batch.storage} className={primary} onClick={() => onStorage(storage)}>{t("Preview storage change")}</button>
  }>
    <div className="space-y-5">
      <p className="font-semibold">{slot.recipe?.name}</p>
      <p className="text-sm text-primary/65">{t("Cooked: {count} servings", { count: batch.portions })}</p>
      <p className="rounded-lg bg-secondary p-3 text-sm">{t("Remaining for this meal: {count} servings", { count: remaining })}</p>
      {undo ? <p className="text-sm leading-relaxed">{t("Undoing cooking restores its recorded fridge deductions. Review before confirming.")}</p> : <>
        <fieldset disabled={busy} className="space-y-2"><legend className="mb-2 text-sm font-semibold">{t("Storage")}</legend>
          {(["STORED", "FROZEN", "DISCARDED"] as const).map(value => <label key={value} className="flex min-h-11 items-center gap-3 rounded-lg border border-primary/15 px-3 py-2 text-sm">
            <input type="radio" name={storageId} value={value} checked={storage === value} onChange={() => setStorage(value)} />{t({ STORED: "Stored", FROZEN: "Frozen", DISCARDED: "Discarded" }[value])}
          </label>)}
        </fieldset>
        <p className="text-sm leading-relaxed text-primary/65">{t("Storage changes apply to the whole cooked dish.")}</p>
        <details><summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">{t("More portion actions")}</summary>
          <button type="button" className="block min-h-11 w-full py-2 text-left text-sm font-semibold disabled:opacity-40" disabled={busy || batch.storage === "DISCARDED" || (allocation?.eatenPortions ?? 0) > 0} onClick={onRelease}>{t("Release these portions")}</button>
          <p className="text-sm text-primary/65">{t("Released portions can be assigned to another meal.")}</p>
          <button type="button" className="mt-2 block min-h-11 w-full py-2 text-left text-sm font-semibold disabled:opacity-40" disabled={busy || hasEaten} onClick={() => setUndo(true)}>{t("Undo cooking")}</button>
          {hasEaten && <p className="text-sm text-primary/65">{t("Cooking cannot be undone after portions have been eaten.")}</p>}
        </details>
      </>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  </PlannerDialog>;
}
