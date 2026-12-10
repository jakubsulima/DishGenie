import { useState } from 'react';
import { useLanguage } from '../context/languageContext';
import type { MealPlan, PlanSlot } from '../lib/mealPlans';
import { savePlannerRecipe } from '../lib/plannerRecipes';

export default function SaveMealRecipe({ plan, slot }: { plan: MealPlan; slot: PlanSlot }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(slot.recipe?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  return <section className="my-4 border-y border-primary/10 py-2">
    {saved ? <p role="status" className="py-3 text-sm font-semibold">{t('Saved in my recipes')}</p>
      : <><button type="button" className="min-h-11 text-sm font-semibold underline" onClick={() => setOpen(value => !value)}>{t('Save in my recipes')}</button>
      {open && <div className="pb-3">
        <label className="block text-sm">{t('Recipe name')}<input className="my-2 min-h-12 w-full rounded-lg border border-primary/20 px-3" maxLength={160} value={name} disabled={busy}
          onChange={event => setName(event.target.value)} /></label>
        {error && <p role="alert" className="my-2 text-sm text-red-700">{error}</p>}
        <button type="button" disabled={busy || !name.trim()} className="min-h-11 rounded-lg bg-primary px-4 text-sm font-semibold text-white disabled:opacity-50" onClick={() => {
          setBusy(true); setError('');
          void savePlannerRecipe(plan, slot.id, name.trim()).then(() => setSaved(true)).catch((failure: unknown) => {
            const status = failure && typeof failure === 'object' && 'status' in failure ? failure.status : null;
            setError(t(status === 409 ? 'A recipe with this name exists, or the meal changed. Change the name or refresh the plan.' : 'Could not save this recipe. Your meal is unchanged. Retry.'));
          }).finally(() => setBusy(false));
        }}>{t(busy ? 'Saving…' : 'Save recipe')}</button>
      </div>}</>}
  </section>;
}
