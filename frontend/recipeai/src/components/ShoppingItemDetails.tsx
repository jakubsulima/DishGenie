import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../context/languageContext';
import type { MealPlan } from '../lib/mealPlans';
import type { ChecklistItem } from '../lib/shoppingChecklist';
import { shoppingQuantity } from '../lib/shoppingQuantity';
import MealPlanRevision from './MealPlanRevision';

export default function ShoppingItemDetails({ item, plan, disabled, onPlanSaved, onBusyChange, onDraftChange }: {
  item: ChecklistItem; plan: MealPlan; disabled: boolean; onPlanSaved: (plan: MealPlan) => void;
  onBusyChange: (busy: boolean) => void; onDraftChange: (dirty: boolean) => void;
}) {
  const { t, locale } = useLanguage();
  const [revisionBusy, setRevisionBusy] = useState(false);
  const [revisionDirty, setRevisionDirty] = useState(false);
  const busyChanged = useCallback((value: boolean) => { setRevisionBusy(value); onBusyChange(value); }, [onBusyChange]);
  const dirtyChanged = useCallback((value: boolean) => { setRevisionDirty(value); onDraftChange(value); }, [onDraftChange]);
  const [substitute, setSubstitute] = useState(false);
  const [slotId, setSlotId] = useState(item.slotIds[0] ?? '');
  useEffect(() => () => { onBusyChange(false); onDraftChange(false); }, [onBusyChange, onDraftChange]);
  const meals = item.meals ?? [];
  const related = plan.plan.slots.filter(slot => item.slotIds.includes(slot.id) && slot.recipe && !slot.skipped);
  const candidates = related.filter(meal => {
    const savedNames = meals.find(use => use.slotId === meal.id)?.ingredientNames;
    const ingredientNames = savedNames?.length ? savedNames : [item.name];
    const cooked = plan.plan.cycle?.batches.some(batch => batch.status !== 'PLANNED' && batch.allocations.some(allocation => allocation.slotId === meal.id && allocation.status !== 'SKIPPED'));
    return !cooked && meal.recipe?.ingredients.some(ingredient => ingredientNames.some(name => name.toLocaleLowerCase() === ingredient.name.toLocaleLowerCase()));
  });
  const slot = candidates.find(row => row.id === slotId) ?? candidates[0];
  const ingredient = meals.find(meal => meal.slotId === slot?.id)?.ingredientNames.find(name => slot?.recipe?.ingredients.some(i => i.name === name))
    ?? slot?.recipe?.ingredients.find(i => i.name.toLocaleLowerCase() === item.name.toLocaleLowerCase())?.name;
  const hint = item.packageHint;
  const today = new Date().toLocaleDateString('sv-SE');
  return <section className="mb-5 space-y-3 border-b border-primary/10 pb-4 text-left">
    {meals.length > 0 ? <>
      <h3 className="text-sm font-bold">{t('For meals when this list was created')}</h3>
      <ul className="space-y-2 text-sm">{meals.map(meal => <li key={meal.slotId} className="flex flex-wrap justify-between gap-x-3">
        <Link className="min-h-11 min-w-0 break-words py-2 underline" to={`/MealPlanner?plan=${encodeURIComponent(plan.id)}#meal-slot-${meal.slotId}`}>{meal.date} · {meal.recipeName}</Link>
        <span className="inline-flex min-h-11 items-center">{shoppingQuantity(meal.amount, meal.unit, locale)}</span>
      </li>)}</ul>
    </> : candidates.length > 0 && <><h3 className="text-sm font-bold">{t('Related meals')}</h3>{related.map(meal =>
      <Link key={meal.id} className="block min-h-11 py-2 text-sm underline" to={`/MealPlanner?plan=${encodeURIComponent(plan.id)}#meal-slot-${meal.id}`}>{meal.date} · {meal.recipe?.name}</Link>)}</>}
    {item.usedFromFridge > 0 && <p className="text-sm text-primary/70">{t('Covered by home stock when the list was created: {amount}', { amount: shoppingQuantity(item.usedFromFridge, item.unit, locale) })}</p>}
    {hint && <div className="rounded-lg bg-secondary/40 p-3 text-sm">
      <p className="font-semibold">{t('Package suggestion')}: {hint.packages} × {shoppingQuantity(hint.packageAmount, hint.unit, locale)}</p>
      <p>{hint.productName} · {hint.store}</p>
      {hint.leftoverAmount > 0 && <p>{t('Left after using the required amount: {amount}', { amount: shoppingQuantity(hint.leftoverAmount, hint.unit, locale) })}</p>}
      <p className="mt-1 text-primary/70">{hint.conditions}</p>
      <p className="text-primary/70">{t('Offer valid until {date}', { date: hint.validTo })}</p>
      {hint.validTo < today && <p className="mt-1 font-semibold text-amber-800">{t('This offer has expired. Check the current package in store.')}</p>}
      {/^https?:\/\//i.test(hint.sourceUrl) && <a className="inline-flex min-h-11 items-center underline" href={hint.sourceUrl} target="_blank" rel="noreferrer">{t('Source')}</a>}
    </div>}
    {candidates.length > 0 && !disabled && <details onToggle={event => { if (!event.currentTarget.open) { setSubstitute(false); onDraftChange(false); } }}>
      <summary className="min-h-12 cursor-pointer py-3 text-sm font-semibold" onClick={event => {
        if (revisionBusy || substitute && revisionDirty && event.currentTarget.parentElement?.hasAttribute('open') && !window.confirm(t('Discard unfinished changes?'))) event.preventDefault();
      }}>{t('Product unavailable in store?')}</summary>
      <p className="my-2 text-sm">{t('Choose one meal to change. Your saved shopping list stays unchanged; edit its products manually after applying.')}</p>
      <label className="block text-sm">{t('Meal')}<select className="my-2 min-h-12 w-full rounded-lg border border-primary/20 px-3" value={slot?.id ?? ''} disabled={substitute} onChange={event => setSlotId(event.target.value)}>
        {candidates.map(meal => <option key={meal.id} value={meal.id}>{meal.date} · {meal.recipe?.name}</option>)}
      </select></label>
      {!substitute && <button type="button" className="min-h-11 text-sm font-semibold underline" onClick={() => setSubstitute(true)}>{t('Find a replacement for this meal')}</button>}
      {substitute && slot && <MealPlanRevision key={slot.id} plan={plan} slot={slot} disabled={disabled} onApplied={onPlanSaved}
        autoStart initialIntent="SUBSTITUTE" initialIngredient={ingredient} onBusyChange={busyChanged} onDraftChange={dirtyChanged} />}
    </details>}
  </section>;
}
