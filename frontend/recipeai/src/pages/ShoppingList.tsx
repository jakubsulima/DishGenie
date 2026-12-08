import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLanguage } from '../context/languageContext';
import { useUser } from '../context/context';
import { getMealPlan, listMealPlans, type MealPlan, type PlanSummary } from '../lib/mealPlans';
import { getMealPlanWorkspace } from '../lib/shoppingChecklist';
import { getTrip, listTrips, type ShoppingTrip } from '../lib/weekCycle';
import { shoppingQuantity } from '../lib/shoppingQuantity';
import SimplePlanShopping from '../components/SimplePlanShopping';
import ManualShoppingChecklist from '../components/ManualShoppingChecklist';
import PlannerDialog from '../components/PlannerDialog';

export default function ShoppingList() {
  const { t, locale } = useLanguage();
  const { user } = useUser();
  const [params, setParams] = useSearchParams();
  const planId = params.get('plan'), tripId = params.get('trip'), manual = params.has('manual');
  const [data, setData] = useState<{ plan: MealPlan | null; activeId: string | null; trip: ShoppingTrip | null } | null>(null);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<{ plans: PlanSummary[]; trips: ShoppingTrip[] } | null>(null);
  const [historyError, setHistoryError] = useState(false);
  const account = String(user?.id ?? 'session');

  useEffect(() => {
    let active = true;
    setData(null); setError(false);
    void (async () => {
      const workspace = await getMealPlanWorkspace();
      const selected = manual ? null : planId ?? workspace.activePlanId;
      const [plan, trip] = await Promise.all([selected && !tripId ? getMealPlan(selected) : null, tripId ? getTrip(tripId) : null]);
      if (active) setData({ plan, activeId: workspace.activePlanId, trip });
    })().catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [planId, tripId, manual, reload, account]);

  async function openHistory() {
    setHistoryOpen(true); setHistoryError(false);
    try {
      const [plans, trips] = await Promise.all([listMealPlans(), listTrips()]);
      setHistory({ plans, trips: trips.filter(trip => trip.status === 'COMPLETED') });
    } catch { setHistoryError(true); }
  }
  const options = <>
    <Link className="block min-h-12 py-3 text-sm font-semibold underline" to="/MealPlanner">{t('Meal planner')}</Link>
    <button type="button" className="block min-h-12 w-full py-3 text-left text-sm font-semibold" onClick={() => void openHistory()}>{t('Shopping history')}</button>
    {manual && data?.activeId && <button type="button" className="block min-h-12 w-full py-3 text-left text-sm font-semibold" onClick={() => setParams({})}>{t('Active shopping list')}</button>}
  </>;
  return <div className="mx-auto max-w-4xl">
    {error ? <div role="alert" className="m-4 rounded-lg bg-amber-50 p-4">{t('Could not load this shopping list. Refresh and try again.')}
      <button type="button" className="ml-2 min-h-11 underline" onClick={() => setReload(value => value + 1)}>{t('Retry')}</button>
    </div> : !data ? <p role="status" className="p-4">{t('Loading shopping list...')}</p>
      : data.trip ? <section className="px-4 py-5 text-primary">
        <h1 className="text-2xl font-bold">{t('Shopping history')}</h1>
        <p className="my-2 text-sm text-primary/65">{new Date(data.trip.createdAt).toLocaleDateString(locale)}</p>
        <ul className="divide-y divide-primary/10">{data.trip.trip.lines.filter(line => line.importStatus !== null).map(line =>
          <li key={line.id} className="flex justify-between gap-3 py-3"><span>{line.name}</span><span>{line.purchasedAmount === null ? t('Unknown') : shoppingQuantity(line.purchasedAmount, line.purchasedUnit, locale)}</span></li>)}</ul>
        <Link className="inline-flex min-h-12 items-center underline" to="/ShoppingList">{t('Active shopping list')}</Link>
      </section> : data.plan ? <SimplePlanShopping key={`${account}:${data.plan.id}`} initial={data.plan}
        readOnly={data.plan.id !== data.activeId} sourceSelector={options} />
        : <ManualShoppingChecklist key={`${account}:manual`} options={options} />}
    <PlannerDialog open={historyOpen} title={t('Shopping history')} onClose={() => setHistoryOpen(false)}>
      {historyError ? <p role="alert">{t('Could not load this shopping list. Refresh and try again.')}</p> : !history ? <p role="status">{t('Loading shopping list...')}</p>
        : <div className="divide-y divide-primary/10">
          {history.plans.map(plan => <button key={plan.id} type="button" className="block min-h-12 w-full py-3 text-left"
            onClick={() => { setParams({ plan: plan.id }); setHistoryOpen(false); }}>{new Date(`${plan.startDate}T12:00:00`).toLocaleDateString(locale)} · {t('Meal plan')}</button>)}
          {history.trips.map(trip => <button key={trip.id} type="button" className="block min-h-12 w-full py-3 text-left"
            onClick={() => { setParams({ trip: trip.id }); setHistoryOpen(false); }}>{new Date(trip.createdAt).toLocaleDateString(locale)} · {t('Shopping completed')}</button>)}
          {!history.plans.length && !history.trips.length && <p>{t('No previous shopping lists.')}</p>}
        </div>}
    </PlannerDialog>
  </div>;
}
