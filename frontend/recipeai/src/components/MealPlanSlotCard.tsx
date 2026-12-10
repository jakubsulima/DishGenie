import { useCallback, useMemo, useState, type ReactNode } from "react";
import MealPlanRevision from "./MealPlanRevision";
import PlannerDialog from "./PlannerDialog";
import PlannerMenu from "./PlannerMenu";
import PlannerDisclosure from "./PlannerDisclosure";
import { useLanguage } from "../context/languageContext";
import { type MealPlan, type PlanSlot, type PlanRecipe } from "../lib/mealPlans";

import RecipeReader from './RecipeReader';
import SaveMealRecipe from './SaveMealRecipe';
import { previewChange, applyChange } from '../lib/weekCycle';
import { apiClient } from '../lib/hooks';
import { scaleRecipe } from '../lib/recipe';

export default function MealPlanSlotCard({ slot, busy, cooked = false, recipePortions, onGenerate, onChange, plan, onApplied, onDraftChange, onBusyChange, extraMenuItems, planningMenuItems, recipeActions, status, archived = false }: {
  extraMenuItems?: ReactNode; planningMenuItems?: ReactNode; recipeActions?: (close: () => void) => ReactNode; status?: ReactNode;
  archived?: boolean; recipePortions?: number; plan?: MealPlan; onApplied?: (plan: MealPlan) => void;
  onDraftChange?: (slotId: string, dirty: boolean) => void;
  onBusyChange?: (slotId: string, busy: boolean) => void;
  slot: PlanSlot; busy: boolean; cooked?: boolean; onGenerate: () => void;
  onChange: (action: "LOCK" | "UNLOCK" | "SKIP" | "RESTORE" | "SERVINGS", servings?: number) => void;
}) {
  const { t, locale } = useLanguage();
  const [panel, setPanel] = useState<"recipe" | "edit" | null>(null);
  const [initialDraft, setInitialDraft] = useState<PlanRecipe | undefined>();
  const [editorVisited, setEditorVisited] = useState(false);
  const draftChanged = useCallback((dirty: boolean) => onDraftChange?.(slot.id, dirty), [onDraftChange, slot.id]);
  const busyChanged = useCallback((busy: boolean) => onBusyChange?.(slot.id, busy), [onBusyChange, slot.id]);
  const recipe = slot.recipe;
  const plannerRecipe = useMemo(() => recipe ? {
    recipe: { ...recipe, title: recipe.name, locale: recipe.locale ?? locale },
    portions: recipePortions ?? slot.servings,
  } : null, [recipe, recipePortions, slot.servings, locale]);
  const mealLabel = t(slot.mealType === "BREAKFAST" ? "Breakfast" : slot.mealType === "LUNCH" ? "Lunch" : "Dinner");
  const dayLabel = new Date(`${slot.date}T12:00:00`).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" });
  const button = "min-h-11 rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-40 hover:bg-primary/5";
  const menuButton = `${button} block w-full text-left`;
  return <article id={`meal-slot-${slot.id}`} className={`planner-meal-card mt-3 min-w-0 rounded-xl border border-primary/15 bg-white p-4 ${slot.skipped ? "text-primary/60" : "text-primary"}`}>
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2">
      <div className="contents">
        <h3 className="col-span-2 text-xs font-semibold uppercase tracking-wide text-primary/65">{mealLabel}</h3>
        {slot.skipped ? <p className="mt-1 text-sm">{t("Meal skipped")}</p> : recipe ? <>
          <h4 className="mt-1 min-w-0 break-words text-base font-semibold sm:text-lg"><button type="button" onClick={() => setPanel("recipe")} className="planner-open-recipe min-h-11 w-full text-left leading-snug hover:underline">{recipe.name}<span aria-hidden="true" className="ml-2 text-primary/50">›</span></button></h4>
        </> : <button type="button" disabled={busy || slot.locked || archived} onClick={onGenerate} className={`${button} -ml-3 mt-1 justify-self-start text-left`}>+ {t("Add meal")}</button>}
      </div>
      <div className="flex shrink-0 items-center gap-1 self-center">
        {(!cooked || extraMenuItems) && <PlannerMenu modal label={t("Meal options")}>
          {recipe && <p className="mb-3 text-sm leading-relaxed text-primary/65">{recipe.name}</p>}
          {recipe && !slot.skipped && !cooked && !archived && <button type="button" disabled={busy || slot.locked || archived} onClick={onGenerate} className={menuButton}>{t("Swap")}</button>}
          {recipe && plan && onApplied && !slot.skipped && !cooked && !archived && <button type="button" disabled={busy || slot.locked || archived} onClick={() => { setEditorVisited(true); setPanel("edit"); }} className={menuButton}>{t("Edit recipe")}</button>}
          {extraMenuItems}
          {!slot.skipped && !cooked && !archived && <PlannerDisclosure title={t("Servings and planning")} className="my-2 border-y border-primary/10">
          <div className="flex items-center justify-between gap-2 px-2 py-1">
            <span className="text-sm">{t("{count} servings", { count: slot.servings })}</span>
            <div className="flex"><button type="button" aria-label={t("Decrease servings")} disabled={busy || slot.locked || slot.servings <= 1} onClick={() => onChange("SERVINGS", slot.servings - 1)} className={button}>−</button>
              <button type="button" aria-label={t("Increase servings")} disabled={busy || slot.locked || slot.servings >= 100} onClick={() => onChange("SERVINGS", slot.servings + 1)} className={button}>+</button></div>
          </div>
          {recipe && <button type="button" disabled={busy} onClick={() => onChange(slot.locked ? "UNLOCK" : "LOCK")} aria-pressed={slot.locked} className={menuButton}>{t(slot.locked ? "Allow replanning" : "Keep when replanning")}</button>}
          {planningMenuItems}
          </PlannerDisclosure>}
          {!cooked && !archived && <button type="button" disabled={busy || slot.locked || archived} onClick={() => onChange(slot.skipped ? "RESTORE" : "SKIP")} className={menuButton}>{t(slot.skipped ? "Restore meal" : "Skip meal")}</button>}
        </PlannerMenu>}
      </div>
    </div>
    {recipe && !slot.skipped && <p className="mt-1 text-xs text-primary/65">{recipe.timeToPrepare} · {t("{count} servings", { count: slot.servings })}</p>}
    {slot.locked && !cooked && !archived && <p className="mt-1 text-xs font-semibold">{t("Kept when replanning")}</p>}
    {status}
    {slot.generationStatus === "FAILED" && <p className="mt-2 text-sm text-red-700">{t("Generation failed. Your previous meal is kept; you can retry.")}</p>}
    {recipe && <PlannerDialog recipeScreen backLabel={panel === "recipe" ? t("Meal planner") : undefined} open={panel !== null} title={panel === "edit" ? t("Edit recipe") : `${dayLabel} · ${mealLabel}`} onClose={() => { setPanel(null); setEditorVisited(false); setInitialDraft(undefined); }}>
      {panel === "recipe" && plannerRecipe && <RecipeReader persistServings recipe={plannerRecipe.recipe} initialServings={plannerRecipe.portions}
        previewOnly={cooked || archived} disabled={busy || slot.locked || archived} guardNavigation={false} onDraftChange={draftChanged}
        onSave={cooked || archived || !plan || !onApplied ? undefined : async draft => {
          const servings = slot.servings + draft.servings - plannerRecipe.portions;
          if (servings < 1 || servings > 100) throw new Error(t('Choose a valid serving count for this meal.'));
          const saved = plan.plan.schemaVersion >= 4
            ? await applyChange(plan, (await previewChange(plan, { action: 'RECIPE', slotId: slot.id, recipe: draft, portions: servings })).id)
            : await apiClient<MealPlan>(`v3/meal-plans/${plan.id}/slots/${slot.id}`, true, { version: plan.version, action: 'SERVINGS', servings });
          onApplied(saved);
          const updated = saved.plan.slots.find(item => item.id === slot.id)?.recipe ?? draft;
          const displayed = scaleRecipe(updated, draft.servings);
          return { ...displayed, title: displayed.name };
        }}
        onEdit={cooked || archived || !plan || !onApplied ? undefined : draft => { setInitialDraft(draft); setEditorVisited(true); setPanel('edit'); }}
        primary={recipeActions?.(() => setPanel(null))}
        actions={<>
          {plan && <SaveMealRecipe plan={plan} slot={slot} />}
          {!slot.skipped && !cooked && !archived && <button type="button" disabled={busy || slot.locked || archived} onClick={() => { setPanel(null); onGenerate(); }} className={button}>{t('Swap')}</button>}
        </>} />}
      <div>{panel === "edit" && editorVisited && plan && onApplied && <MealPlanRevision initialRecipe={initialDraft} displayServings={plannerRecipe?.portions} autoStart plan={plan} slot={slot} disabled={busy} onApplied={saved => { setPanel("recipe"); setInitialDraft(undefined); setEditorVisited(false); onApplied(saved); }} onDraftChange={draftChanged} onBusyChange={busyChanged} />}</div>
    </PlannerDialog>}
  </article>;
}
