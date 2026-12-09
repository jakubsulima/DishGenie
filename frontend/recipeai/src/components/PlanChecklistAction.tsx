import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLanguage } from '../context/languageContext';
import type { MealPlan } from '../lib/mealPlans';
import { createShoppingChecklist } from '../lib/shoppingChecklist';

export default function PlanChecklistAction({ plan, disabled = false, archived = false }: { plan: MealPlan; disabled?: boolean; archived?: boolean }) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const path = `/ShoppingList?plan=${encodeURIComponent(plan.id)}`;
  const style = 'inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-6 py-3 text-sm font-bold text-white disabled:opacity-50 sm:w-auto';
  return <div className="simple-plan-actions mt-5 text-right">
    {plan.plan.shopping?.frozen || archived ? <Link className={style} to={path}>{t('Open shopping list')} →</Link>
      : <button type="button" className={style} disabled={disabled || busy || !plan.plan.slots.some(slot => slot.recipe && !slot.skipped)
          || plan.plan.slots.some(slot => !slot.skipped && !slot.recipe)} onClick={() => {
        setBusy(true); setError(false);
        void createShoppingChecklist(plan).then(() => navigate(path)).catch(() => setError(true)).finally(() => setBusy(false));
      }}>{t(busy ? 'Creating shopping list…' : 'Create shopping list')}</button>}
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{t('Could not create the list. Refresh the meal plan and try again.')}</p>}
  </div>;
}
