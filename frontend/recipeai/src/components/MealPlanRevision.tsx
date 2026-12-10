import MealChangeSummary from "./MealChangeSummary";
import { previewChange, applyChange, type ChangePreview } from "../lib/weekCycle";
import { cycleError } from "../lib/cycleErrors";
import RecipeSnapshotEditor from "./RecipeSnapshotEditor";
import { useOffersAccess } from "../context/offersAccessContext";
import { captureEvent } from "../lib/posthog";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLanguage } from "../context/languageContext";
import { latestPlanRevision, applyRevision, previewRevision, undoRevision, type MealPlan, type PlanSlot, type PlanRecipe, type RevisionIntent, type RevisionPreview } from "../lib/mealPlans";
import { getOffers, type CatalogOffer } from "../lib/planPricing";
import { scalePlanRecipe } from '../lib/simpleMealPlan';
import RecipeDetails from './RecipeDetails';
import RecipeFooter from './RecipeFooter';
import { useRecipeCloseGuard } from './RecipeDialogContext';
export default function MealPlanRevision({ plan, slot, disabled, onApplied, autoStart = false, onDraftChange, onBusyChange, initialIntent = "MANUAL", initialIngredient, initialRecipe, displayServings }: { plan: MealPlan; slot: PlanSlot; disabled: boolean; onApplied: (plan: MealPlan) => void; autoStart?: boolean; onDraftChange?: (dirty: boolean) => void; onBusyChange?: (busy: boolean) => void; initialIntent?: RevisionIntent; initialIngredient?: string; initialRecipe?: PlanRecipe; displayServings?: number }) {
  const offersAvailable = useOffersAccess();
  const { t, locale } = useLanguage();
  const [open, setOpen] = useState(autoStart);
  const [intent, setIntent] = useState<RevisionIntent>(initialIntent);
  const [draft, setDraft] = useState<PlanRecipe | null>(() => autoStart ? structuredClone(initialRecipe ?? (slot.recipe ? scalePlanRecipe(slot.recipe, displayServings ?? slot.servings) : null)) : null);
  const [ingredient, setIngredient] = useState(initialIngredient ?? slot.recipe?.ingredients[0]?.name ?? "");
  const [replacement, setReplacement] = useState("");
  const [minutes, setMinutes] = useState(20);
  const [comment, setComment] = useState("");
  const [offers, setOffers] = useState<CatalogOffer[]>([]);
  const [offerId, setOfferId] = useState("");
  const [cyclePreview, setCyclePreview] = useState<ChangePreview | null>(null);
  const [preview, setPreview] = useState<RevisionPreview | null>(null);
  const [undoId, setUndoId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(Boolean(initialRecipe));
  useEffect(() => { onDraftChange?.(dirty); }, [dirty, onDraftChange]);
  useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
  useEffect(() => () => { onDraftChange?.(false); onBusyChange?.(false); }, [onDraftChange, onBusyChange]);
  useRecipeCloseGuard(useCallback(() => !busy && (!dirty || window.confirm(t('Discard unfinished changes?'))), [busy, dirty, t]));
  const originalServings = useRef(slot.servings);
  const editVersion = useRef(0);
  const invalidatePreview = () => { editVersion.current++; setPreview(null); setCyclePreview(null); setDirty(true); };
  useEffect(() => {
    if (!offersAvailable && intent === "DEAL") {
      editVersion.current++; setIntent("MANUAL"); setPreview(null); setCyclePreview(null);
    }
  }, [offersAvailable, intent]);
  const request = useRef({ signature: "", id: "", recipe: autoStart ? JSON.stringify(slot.recipe) : "" });
  const staleDraft = open && (request.current.recipe !== JSON.stringify(slot.recipe) || originalServings.current !== slot.servings);
  const locked = disabled || busy || (slot.locked && plan.plan.schemaVersion !== 5) || slot.skipped || intent === "DEAL" && !offersAvailable;
  const button = "rounded-lg border border-primary/20 px-4 py-2 text-sm disabled:opacity-40";
  const field = "min-w-0 w-full rounded-lg border border-primary/20 p-2";
  const begin = () => {
    if (dirty && !window.confirm(t("Discard the unfinished recipe changes?"))) return;
    request.current = { signature: "", id: "", recipe: JSON.stringify(slot.recipe) };
    originalServings.current = slot.servings;
    setDraft(slot.recipe ? scalePlanRecipe(structuredClone(slot.recipe), displayServings ?? slot.servings) : null); invalidatePreview(); setDirty(false); setOpen(true); setError(""); setIntent(initialIntent); setIngredient(initialIngredient ?? slot.recipe?.ingredients[0]?.name ?? "");
  };
  useEffect(() => {
    if (!open) return;
    let ignore = false;
    void latestPlanRevision(plan.id, slot.id).then(result => { if (!ignore) setUndoId(result.id ?? null); }).catch(() => {});
    return () => { ignore = true; };
  }, [open, plan.id, slot.id]);
  useEffect(() => {
    if (!open || intent !== "DEAL" || !offersAvailable) return;
    let ignore = false;
    const settings = plan.plan.settings;
    void getOffers(settings.stores, settings.shopping?.shoppingDate ?? settings.startDate).then(result => {
      const cards = settings.shopping?.loyaltyStores ?? []; const coupons = settings.shopping?.confirmedCouponOffers ?? [];
      if (ignore) return;
      setOffers(result.offers.filter(o => (!o.details.loyaltyRequired || cards.includes(o.details.store)) && (!(o.details.couponRequired ?? o.details.loyaltyRequired) || coupons.includes(o.id))));
    }).catch(() => { if (!ignore) setOffers([]); });
    return () => { ignore = true; };
  }, [open, intent, offersAvailable, plan.plan.settings]);
  const action = async (operation: () => Promise<void>) => {
    if (locked || staleDraft) return; setBusy(true); setError("");
    try { await operation(); } catch (failure) { setError(plan.plan.schemaVersion >= 4 && intent === "MANUAL"
      ? cycleError(failure, t) : t("Could not revise this meal. Check your changes or refresh the plan before retrying.")); }
    finally { setBusy(false); }
  };
  const propose = () => void action(async () => {
    if (!draft) return;
    const servings = slot.servings + draft.servings - (displayServings ?? slot.servings);
    if(servings<1 || servings>100) throw new Error(t("Choose a valid serving count for this meal."));
    const fields = { intent, servings, ...(intent === "MANUAL" ? { recipe: draft } : {}), ingredient, replacement, comment, offerId: offerId || undefined, ...(intent === "FASTER" ? { maxMinutes: minutes } : {}) };
    const signature = JSON.stringify({ fields, version: plan.version });
    if (request.current.signature !== signature) request.current = { ...request.current, signature, id: crypto.randomUUID() };
    const version = editVersion.current;
    if (plan.plan.schemaVersion >= 4 && intent === "MANUAL") {
      const result = await previewChange(plan, {action:"RECIPE", slotId:slot.id, recipe:draft, portions:slot.servings + draft.servings - (displayServings ?? slot.servings)});
      if (version === editVersion.current) {
        setCyclePreview(result);
        setPreview({id:result.id,planVersion:result.planVersion,slotId:slot.id,before:slot.recipe ?? draft,
          after:result.after.slots.find(s=>s.id===slot.id)?.recipe ?? draft,shoppingBefore:result.shoppingBefore,
          shoppingAfter:result.shoppingAfter,expiresAt:result.expiresAt});
        setDirty(true);
        captureEvent("post_shopping_change_previewed", {operation:"RECIPE",affectedSlotCount:result.affectedSlots.length});
      }
    } else {
      const result = await previewRevision(plan, slot.id, { ...fields, requestId: request.current.id });
      if (version === editVersion.current) { setCyclePreview(null); setPreview(result); setDirty(true); }
    }
  });
  const quantities = (shopping: RevisionPreview["shoppingAfter"]) => shopping.items.map(i => `${i.name}: ${i.amount ?? t("Check quantity")} ${i.unit}`).join(" · ");
  const previewServings = cyclePreview?.after.slots.find(meal=>meal.id===slot.id)?.servings ?? preview?.servingsAfter ?? slot.servings;
  const displayedRecipe = preview ? scalePlanRecipe(preview.after, previewServings) : null;
  return <div className="mt-4 border-t border-primary/10 pt-3">
    <div className="flex flex-wrap gap-2"><button type="button" className={button} hidden={autoStart && open && !staleDraft} disabled={locked} onClick={begin}>{t("Edit recipe")}</button>
      {undoId && <button type="button" className={button} disabled={locked || staleDraft} onClick={() => { if (dirty && !window.confirm(t("Discard the unfinished recipe changes?"))) return; void action(async () => { const version = editVersion.current; const result = await undoRevision(plan, slot.id, undoId);
        if (version === editVersion.current) {
          request.current = { signature: "", id: "", recipe: JSON.stringify(slot.recipe) };
          setDraft(structuredClone(slot.recipe)); setCyclePreview(null); setPreview(result); setDirty(true); setOpen(true);
        } }); }}>{t("Preview undo")}</button>}</div>
    {open && draft && <div className="mt-4 space-y-3" role="region" aria-label={t("Edit recipe")}>
      {staleDraft && <p role="alert" className="text-amber-900">{t("This meal changed while you were editing. Your draft is kept. Reopen the editor to edit the current meal.")}</p>}
      <fieldset disabled={locked} onChange={invalidatePreview} className="space-y-3">
      <label className="block">{t("Change type")}<select className={field} value={intent} disabled={busy} onChange={e => { setIntent(e.target.value as RevisionIntent); setPreview(null); }}>
        <option value="MANUAL">{t("Edit manually")}</option><option value="SUBSTITUTE">{t("Replace ingredient")}</option>{offersAvailable && <option value="DEAL">{t("Use another offer")}</option>}<option value="FASTER">{t("Make it faster")}</option><option value="SIMPLIFY">{t("Simplify recipe")}</option><option value="TRANSLATE_PL">{t("Translate into Polish")}</option>
      </select></label>
      {intent !== "MANUAL" && intent !== "TRANSLATE_PL" && <p className="text-sm">{t("AI changes use your recipe allowance.")}</p>}
      {intent === "TRANSLATE_PL" && <p className="text-sm">{t("Translate the name, description, ingredients and instructions. Quantities and servings stay the same. Uses your recipe allowance.")}</p>}
      {intent === "MANUAL" && <>
        <RecipeSnapshotEditor recipe={draft} allowServings={plan.plan.schemaVersion >= 4} onChange={recipe=>{setDraft(recipe);invalidatePreview();}}/>
        <p className="text-sm">{t("When changing ingredients, update the instructions too.")}</p>
      </>}
      {intent === "SUBSTITUTE" && <><label className="block">{t("Ingredient")}<select className={field} value={ingredient} onChange={e => setIngredient(e.target.value)}>{slot.recipe?.ingredients.map((i, n) => <option key={n}>{i.name}</option>)}</select></label><label className="block">{t("Replacement")}<input className={field} value={replacement} maxLength={160} onChange={e => setReplacement(e.target.value)} /></label></>}
      {intent === "DEAL" && <label className="block">{t("Available offer")}<select className={field} value={offerId} onChange={e => setOfferId(e.target.value)}><option value="">{t("Choose an offer")}</option>{offers.map(o => <option key={o.id} value={o.id}>{o.details.productName} · {o.details.store}</option>)}</select></label>}
      {intent === "FASTER" && <label className="block">{t("Maximum minutes per meal")}<input className={field} type="number" min={5} max={plan.plan.settings.maxMinutes} value={minutes} onChange={e => setMinutes(Number(e.target.value))} /></label>}
      {intent !== "MANUAL" && <label className="block">{t("Reason or request (optional)")}<textarea className={field} maxLength={1000} value={comment} onChange={e => setComment(e.target.value)} /></label>}
      {!preview && <RecipeFooter><div className="flex flex-wrap gap-2"><button type="button" className={button} disabled={locked || staleDraft || intent === "DEAL" && !offersAvailable} onClick={propose}>{busy ? t("Preparing preview...") : t("Preview change")}</button><button type="button" hidden={autoStart} className={button} disabled={busy} onClick={() => { if (!dirty || window.confirm(t("Discard the unfinished recipe changes?"))) { setOpen(false); setDirty(false); } }}>{t("Close")}</button></div></RecipeFooter>}
      </fieldset>
      {preview && displayedRecipe && <section className="space-y-3 rounded-xl bg-primary/5 p-3" aria-label={t("Change preview")}>
        {preview.planVersion !== plan.version && !staleDraft && <p role="status">{t("The plan, visit or fridge changed. Refresh and preview again.")}</p>}
        {cyclePreview ? <MealChangeSummary plan={plan} preview={cyclePreview}/> : <>
        <p className="text-sm">{preview.before.name} → {preview.after.name}</p>
        <RecipeDetails recipe={displayedRecipe} servings={previewServings} />
        <p className="text-sm">{t("Shopping before")}: {quantities(preview.shoppingBefore)}</p><p className="text-sm">{t("Shopping after")}: {quantities(preview.shoppingAfter)}</p>
        {preview.quoteAfter?.baskets.map(after => {
          const before = preview.quoteBefore?.baskets.find(b => b.option === after.option);
          const money = (n: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "PLN" }).format(n);
          return <p className="text-sm" key={after.option}>{after.option}: {t("Known prices")}: {before ? money(before.knownTotal) : "?"} → {money(after.knownTotal)} · {t("Missing prices")}: {after.missingItems}
            {before && before.missingItems === 0 && after.missingItems === 0 && <span> · {t("Change in shopping cost")}: {money(after.knownTotal - before.knownTotal)}</span>}</p>;
        })}
        {preview.unusedProducts && <p>{t("No longer needed")}: {preview.unusedProducts.join(", ") || "—"}</p>}
        {preview.affectedSlots && <div>
          <p>{t("Affected meals")}: {preview.affectedSlots.length}</p>
          <ul className="mt-2 space-y-2 text-sm" aria-label={t("Affected meals")}>{preview.affectedSlots.map(id=>{
            const affected=plan.plan.slots.find(s=>s.id===id);
            return affected && <li key={id}><time dateTime={affected.date}>{new Date(`${affected.date}T12:00:00`).toLocaleDateString(locale,{day:"numeric",month:"short"})}</time> · {t(affected.mealType === "BREAKFAST" ? "Breakfast" : affected.mealType === "LUNCH" ? "Lunch" : "Dinner")} · {t("{count} servings",{count:affected.servings})}<br/>{affected.recipe?.name} → {preview.after.name}</li>;
          })}</ul>
        </div>}
        <p className="text-sm">{t(plan.plan.shopping?.frozen ? "Your saved shopping list stays unchanged. Correct it manually if needed." : "Cost is recalculated after applying. Missing prices do not confirm savings.")}</p>
        </>}
        <RecipeFooter><button type="button" className={button} disabled={locked || staleDraft || preview.planVersion !== plan.version} onClick={() => void action(async () => {
          const updated = cyclePreview ? await applyChange(plan, cyclePreview.id) : await applyRevision(plan, slot.id, preview.id); setUndoId(cyclePreview ? null : preview.id); setCyclePreview(null); setPreview(null); setOpen(autoStart); setDirty(false);
          const savedRecipe = updated.plan.slots.find(s => s.id === slot.id)?.recipe ?? slot.recipe;
          request.current = { signature: "", id: "", recipe: JSON.stringify(savedRecipe) };
          setDraft(structuredClone(savedRecipe)); setIngredient(savedRecipe?.ingredients[0]?.name ?? ""); setIntent("MANUAL"); onApplied(updated);
          if (cyclePreview) captureEvent("post_shopping_change_applied", {affectedSlotCount:cyclePreview.affectedSlots.length});
          else captureEvent("meal_plan_revision_applied", { planId: plan.id, slotId: slot.id, revisionId: preview.id, intentCode: intent });
        })}>{t("Apply this change")}</button></RecipeFooter>
      </section>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
    </div>}
  </div>;
}
