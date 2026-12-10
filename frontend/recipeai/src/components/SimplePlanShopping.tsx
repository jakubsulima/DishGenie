import ShoppingItemDetails from './ShoppingItemDetails';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../context/languageContext';
import { useUser } from '../context/context';
import useShoppingChecklist from '../hooks/useShoppingChecklist';
import { formatPlanDateRange, type MealPlan } from '../lib/mealPlans';
import ShoppingChecklistView from './ShoppingChecklistView';

export default function SimplePlanShopping({ initial, sourceSelector, readOnly = false }: { initial: MealPlan; sourceSelector?: ReactNode; readOnly?: boolean }) {
  const { t, locale } = useLanguage();
  const { user } = useUser();
  const [detailsBusy, setDetailsBusy] = useState(false);
  const [detailsDirty, setDetailsDirty] = useState(false);
  const { plan, pending, failure, change, retry, discard, adopt } = useShoppingChecklist(initial, String(user?.id ?? 'session'));
  const shopping = plan.plan.shopping;
  return <section className="mx-auto max-w-4xl px-4 pt-5 text-primary sm:pt-8">
    <header className="mb-2">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('Shopping list')}</h1>
      <p className="mt-1 text-sm text-primary/65">{formatPlanDateRange(plan, locale)}</p>
    </header>
    {!shopping || (!shopping.frozen && !readOnly) ? <div className="space-y-4 py-6">
      <p>{t('Create your shopping list after choosing your meals.')}</p>
      <Link className="inline-flex min-h-12 items-center rounded-xl bg-primary px-5 py-3 font-semibold text-white" to={`/MealPlanner?plan=${encodeURIComponent(plan.id)}`}>{t('Back to meal plan')}</Link>
    </div> : <ShoppingChecklistView items={shopping.items} checkedKeys={shopping.checkedKeys} onChange={change} readOnly={readOnly} detailsBusy={detailsBusy} detailsDirty={detailsDirty}
      renderDetails={item => <ShoppingItemDetails key={`${item.key}:${plan.version}`} item={item} plan={plan} disabled={readOnly || pending} onPlanSaved={adopt} onBusyChange={setDetailsBusy} onDraftChange={setDetailsDirty} />}
      options={<>{sourceSelector}<Link className="block min-h-12 py-3 text-sm font-semibold underline" to={`/MealPlanner?plan=${encodeURIComponent(plan.id)}`}>{t('Back to meal plan')}</Link></>}
      status={<>
        {readOnly && <p className="text-sm text-primary/65">{t('Archived shopping list')}</p>}
        {pending && !failure && <p className="sr-only" role="status">{t('Saving change…')}</p>}
        {failure && <div role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm">
          {t(failure === 'conflict' ? 'The list changed. Your choices are kept. Retry to save them.'
            : failure === 'storage' ? 'Local saving is unavailable. Keep this page open until changes are saved.' : 'Offline. Your choices are saved on this phone.')}
          <button type="button" className="ml-2 min-h-11 underline" onClick={() => void retry()}>{t('Retry')}</button>
          <button type="button" className="ml-3 min-h-11 underline" onClick={() => void discard()}>{t('Discard pending changes')}</button>
        </div>}
      </>} />}
  </section>;
}
