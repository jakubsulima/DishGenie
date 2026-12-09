import { useId, useState, type FormEvent } from 'react';
import { useLanguage } from '../context/languageContext';
import {
  changePlanSlot, isSlotGenerating, type GenerationProgress, type MealPlan, type PlanRecipe, type PlanSlot,
} from '../lib/mealPlans';
import { scalePlanRecipe, swapSimpleMeal, updateSimpleMeal } from '../lib/simpleMealPlan';
import { recipeQuantity } from '../lib/recipe';
import { importPlannerRecipe } from '../lib/plannerRecipes';
import SavedRecipePicker from './SavedRecipePicker';
import SaveMealRecipe from './SaveMealRecipe';
import RecipeWarnings from './RecipeWarnings';
import MealPlanningStatus from './MealPlanningStatus';
import PlannerDialog from './PlannerDialog';
import PlannerWeek from './PlannerWeek';
import RecipeSnapshotEditor from './RecipeSnapshotEditor';
import SimplePlanSteps from './SimplePlanSteps';
import PlanChecklistAction from './PlanChecklistAction';

const mealTypes = { BREAKFAST: 'Breakfast', LUNCH: 'Lunch', DINNER: 'Dinner' } as const;
const button = 'min-h-11 rounded-lg px-3 text-sm font-semibold hover:bg-primary/5 disabled:opacity-45';
const primary = 'inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 py-3 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-50';
type Edit = { slot: PlanSlot; recipe: PlanRecipe; servingsText: string; dirty: boolean };

export default function SimplePlanMeals({ plan, focusSlotId, job, waitingForJob, generationError, error, disabled, busy, onResume, onStop, onDraftChange, run, archived = false }: {
  plan: MealPlan; focusSlotId?: string; job: GenerationProgress | null; generationError: string; error: string;
  waitingForJob: boolean; disabled: boolean; busy: boolean; archived?: boolean; onResume: () => void; onStop: () => void;
  onDraftChange: (id: string, dirty: boolean) => void; run: (operation: () => Promise<MealPlan>) => Promise<MealPlan | undefined>;
}) {
  const { t, locale } = useLanguage();
  const formId = useId();
  const [librarySlot, setLibrarySlot] = useState<PlanSlot | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [validationError, setValidationError] = useState('');
  const [saveError, setSaveError] = useState(false);
  const [pendingSlot, setPendingSlot] = useState<string | null>(null);
  const slots = plan.plan.slots;
  const planned = slots.filter(slot => slot.recipe && !slot.skipped).length;
  const remaining = slots.filter(slot => !slot.recipe && !slot.skipped).length;
  const detail = slots.find(slot => slot.id === detailId);
  const editSlot = edit ? slots.find(slot => slot.id === edit.slot.id) : undefined;
  const staleEdit = edit && (!editSlot || editSlot.skipped || editSlot.servings !== edit.slot.servings
    || JSON.stringify(editSlot.recipe) !== JSON.stringify(edit.slot.recipe));

  function beginEdit(slot: PlanSlot) {
    const recipe = slot.recipe ? scalePlanRecipe(slot.recipe, slot.servings) : {
      locale: plan.plan.settings.locale, name: '', description: '', timeToPrepare: '', servings: slot.servings, ingredients: [], instructions: [],
    };
    setDetailId(null);
    setValidationError('');
    setSaveError(false);
    setEdit({ slot, recipe, servingsText: String(slot.servings), dirty: false });
  }

  function closeEdit() {
    if (!edit || busy || (edit.dirty && !window.confirm(t('Discard unfinished changes?')))) return;
    onDraftChange(edit.slot.id, false);
    setEdit(null);
  }

  function changeDraft(current: Edit, recipe: PlanRecipe, servingsText = current.servingsText) {
    onDraftChange(current.slot.id, true);
    setValidationError('');
    setSaveError(false);
    setEdit({ ...current, recipe, servingsText, dirty: true });
  }

  async function saveRecipe(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!edit || disabled || staleEdit) return;
    const instructions = edit.recipe.instructions.map(line => line.trim()).filter(Boolean);
    const { name, timeToPrepare, ingredients, servings } = edit.recipe;
    if (!name.trim() || !timeToPrepare.trim() || !ingredients.length || !instructions.length
      || ingredients.some(item => !item.name.trim() || !item.unit.trim() || item.amount <= 0)) {
      setValidationError(t('Enter a name, preparation time, ingredients and instructions.'));
      return;
    }
    const time = timeToPrepare.trim();
    const saved = await run(() => updateSimpleMeal(plan, {
      action: 'RECIPE', slotId: edit.slot.id, portions: servings,
      recipe: {
        ...edit.recipe, name: name.trim(), timeToPrepare: /^\d+$/.test(time) ? `${time} min` : time,
        instructions, locale: edit.recipe.locale ?? plan.plan.settings.locale,
      },
    }));
    if (saved) {
      onDraftChange(edit.slot.id, false);
      setEdit(null);
    } else setSaveError(true);
  }

  async function changeMeal(slot: PlanSlot, action: () => Promise<MealPlan>) {
    setPendingSlot(slot.id);
    try { await run(action); }
    finally { setPendingSlot(null); }
  }

  return <>
    <SimplePlanSteps step="Meal plan" />
    {waitingForJob ? <p role="status" className="mb-3 text-sm text-primary/70">{t('Loading meal plans...')}</p>
      : <MealPlanningStatus job={job} failure={generationError} planned={planned} remaining={remaining} busy={busy}
        singleMealRunning={slots.some(isSlotGenerating)} onResume={onResume} onStop={onStop} />}
    <PlannerWeek planId={plan.id} slots={slots} visible compact focusSlotId={focusSlotId} renderSlot={slot =>
      <article key={slot.id} id={`meal-slot-${slot.id}`} aria-busy={pendingSlot === slot.id || undefined}
        className="mt-3 min-w-0 rounded-2xl border border-primary/12 bg-white p-3.5 shadow-sm sm:p-5">
        <p className="text-xs font-semibold text-primary/65">{t(mealTypes[slot.mealType])}</p>
        {slot.skipped ? <div className="mt-1 flex items-center justify-between gap-2">
          <p className="text-sm text-primary/70">{t('Meal skipped')}</p>
          <button type="button" className={button} disabled={disabled}
            onClick={() => void changeMeal(slot, () => changePlanSlot(plan, slot.id, 'RESTORE'))}>{t('Restore meal')}</button>
        </div> : <>
          {slot.recipe ? <>
            <h3 className="text-lg font-bold leading-snug sm:text-xl">
              <button type="button" className="min-h-11 max-w-full break-words py-1 text-left hover:underline underline-offset-4"
                onClick={() => setDetailId(slot.id)}>{slot.recipe.name}</button>
            </h3>
            <p className="text-sm text-primary/70">{slot.recipe.timeToPrepare} · {t('{count} servings', { count: slot.servings })}</p>
          </> : <p className="my-1 text-sm text-primary/70">{t('No meal planned')}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-x-1 border-t border-primary/10 pt-2">
            <button type="button" className={button} disabled={disabled || archived} onClick={() => setLibrarySlot(slot)}>{t('From my recipes')}</button>
            {slot.recipe && <button type="button" className={`${button} bg-secondary`} disabled={disabled}
              onClick={() => void changeMeal(slot, () => swapSimpleMeal(plan, slot))}>{t('Swap')}</button>}
            <button type="button" className={button} disabled={disabled} onClick={() => beginEdit(slot)}>
              {t(slot.recipe ? 'Edit' : 'Add recipe')}
            </button>
            <button type="button" className={`${button} ml-auto text-primary/75`} disabled={disabled}
              onClick={() => void changeMeal(slot, () => updateSimpleMeal(plan, { action: 'SKIP', slotId: slot.id }))}>{t('Skip meal')}</button>
          </div>
          {pendingSlot === slot.id && <p role="status" className="mt-1 px-3 text-xs text-primary/75">{t('Saving change…')}</p>}
        </>}
      </article>
    } />
    {librarySlot && <SavedRecipePicker onClose={() => setLibrarySlot(null)} onChoose={recipe => {
      const target = librarySlot;
      if (target.recipe && !target.skipped && !window.confirm(t('Replace this meal with the saved recipe?'))) return;
      setLibrarySlot(null); void changeMeal(target, () => importPlannerRecipe(plan, target.id, recipe.id, target.servings, Boolean(target.recipe && !target.skipped)));
    }} />}
    {planned > 0 && <PlanChecklistAction plan={plan} disabled={disabled} archived={archived} />}
    {detail?.recipe && <PlannerDialog open title={detail.recipe.name} recipeScreen onClose={() => setDetailId(null)}>
      <p className="mb-4 text-sm text-primary/70">{detail.recipe.timeToPrepare} · {t('{count} servings', { count: detail.servings })}</p>
      <RecipeWarnings recipe={detail.recipe} />
      {detail.servings !== detail.recipe.servings && <p className="mb-3 text-sm text-primary/70">{t('Ingredient amounts follow the selected servings. Cooking time and temperature stay unchanged; cook in batches if needed.')}</p>}
      <h3 className="font-bold">{t('Ingredients')}</h3>
      <ul className="mb-5 divide-y divide-primary/10">
        {scalePlanRecipe(detail.recipe, detail.servings).ingredients.map((item, index) => <li key={index} className="flex justify-between gap-4 py-2.5">
          <span>{item.name}</span><span className="shrink-0">{recipeQuantity(item.amount, item.unit, locale)}</span>
        </li>)}
      </ul>
      <SaveMealRecipe key={`${detail.id}:${plan.version}`} plan={plan} slot={detail} />
      <h3 className="font-bold">{t('Instructions')}</h3>
      <ol className="mb-5 list-decimal space-y-3 pl-5 pt-2">{detail.recipe.instructions.map((line, index) => <li key={index}>{line}</li>)}</ol>
    </PlannerDialog>}
    {edit && <PlannerDialog open title={t(edit.slot.recipe ? 'Edit recipe' : 'Add recipe')} recipeScreen onClose={closeEdit}
      footer={<button className={primary} type="submit" form={formId} disabled={disabled || Boolean(staleEdit)}>
        {t(busy ? 'Saving change…' : 'Save recipe changes')}
      </button>}>
      {(validationError || (saveError && error) || staleEdit) && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">
        {staleEdit ? t('This meal changed while you were editing. Your draft is kept. Reopen the editor to edit the current meal.') : validationError || error}
      </p>}
      <form id={formId} onSubmit={event => void saveRecipe(event)}>
        <fieldset className="min-w-0 space-y-4" disabled={busy}>
          <label className="block text-sm font-semibold">{t('Servings')}<input type="number" className="ml-3 min-h-11 w-20 rounded-lg border border-primary/20 px-2"
            min={1} max={100} value={edit.servingsText} required onChange={event => {
              const value = event.target.valueAsNumber;
              changeDraft(edit, Number.isInteger(value) && value >= 1 && value <= 100 ? scalePlanRecipe(edit.recipe, value) : edit.recipe, event.target.value);
            }} /></label>
          <RecipeSnapshotEditor recipe={edit.recipe} onChange={recipe => changeDraft(edit, recipe)} allowServings={false} />
        </fieldset>
      </form>
    </PlannerDialog>}
  </>;
}
