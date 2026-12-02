import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLanguage } from '../context/languageContext';
import { getMealPlan, listMealPlans, preferredMealPlan, type MealPlan, type PlanSummary } from '../lib/mealPlans';
import { getTrip, listTrips, type ShoppingTrip } from '../lib/weekCycle';
import { useUser } from '../context/context';
import { cachedShoppingTrips } from '../lib/shoppingTripQueue';
import PlannerMenu from './PlannerMenu';
import PlannerDisclosure from './PlannerDisclosure';
import ShoppingOffers from './ShoppingOffers';
import ShoppingTripPanel from './ShoppingTripPanel';
import PlanShoppingWorkspace from './PlanShoppingWorkspace';
import SimplePlanShopping from './SimplePlanShopping';
import { isSimplePlan, isSimplePlanSchema } from '../lib/simpleMealPlan';

export default function ShoppingVisitDock({ manual }: { manual: ReactNode | ((options: ReactNode) => ReactNode) }) {
  const { t, locale } = useLanguage();
  const {user}=useUser();const account=String(user?.id??'session');
  const tripRef=useRef<ShoppingTrip|null>(null);
  const [params, setParams] = useSearchParams();
  const planId = params.get('plan'), tripId = params.get('trip'), manualOnly = params.has('manual');
  const [plan, setPlan] = useState<MealPlan | null>(null);
  const [trip, setTrip] = useState<ShoppingTrip | null>(null);
  const [history, setHistory] = useState<ShoppingTrip[]>([]);
  const [plans, setPlans] = useState<PlanSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const button = 'min-h-11 rounded-lg border border-primary/20 px-3 py-2 text-sm font-semibold disabled:opacity-40';

  useEffect(() => {
    let ignore = false;
    setLoading(true); setError(''); setPlan(null); setTrip(null);
    const load = async () => {
      const explicitPlan = planId && !tripId && !manualOnly ? await getMealPlan(planId) : null;
      if (ignore) return;
      if (explicitPlan && isSimplePlan(explicitPlan)) {
        setPlan(explicitPlan);
        return;
      }
      const [tripResult, planResult] = await Promise.allSettled([listTrips(), listMealPlans()]);
      if (ignore) return;
      const trips = tripResult.status === 'fulfilled' ? tripResult.value : cachedShoppingTrips(account);
      const summaries = planResult.status === 'fulfilled' ? planResult.value : [];
      setHistory(trips); setPlans(summaries);
      const currentSimple = !planId && !tripId && !manualOnly
        ? preferredMealPlan(summaries.filter(item => isSimplePlanSchema(item.schemaVersion))) : undefined;
      const selectedTrip = tripId ? trips.find(item => item.id === tripId) ?? await getTrip(tripId)
        : manualOnly || currentSimple ? undefined : trips.find(item => (item.status === 'DRAFT' || item.status === 'IN_PROGRESS') && (!planId || item.planId === planId));
      if (ignore) return;
      if (planId && selectedTrip && selectedTrip.planId !== planId) throw new Error('Shopping visit belongs to another plan');
      setTrip(selectedTrip ?? null);tripRef.current=selectedTrip??null;
      const selectedPlanId = manualOnly ? null : planId ?? currentSimple?.id ?? selectedTrip?.planId ?? (selectedTrip ? null : preferredMealPlan(summaries)?.id);
      if (selectedPlanId) {
        const saved = explicitPlan ?? await getMealPlan(selectedPlanId);
        if (!ignore) setPlan(saved);
      }
      if (!ignore && (tripResult.status === 'rejected' || planResult.status === 'rejected')) setError(t('Could not load the latest data. Refresh before confirming.'));
    };
    void load().catch(() => { if (!ignore) setError(t('Could not load this shopping list. Refresh and try again.')); })
      .finally(() => { if (!ignore) setLoading(false); });
    return () => { ignore = true; };
  }, [planId, tripId, manualOnly, reload, t, account]);

  const savePlan = useCallback((saved: MealPlan) => setPlan(current => current?.id === saved.id && current.version > saved.version ? current : saved), []);
  const saveTrip = useCallback((saved: ShoppingTrip) => {
    const isNew=tripRef.current?.id!==saved.id;tripRef.current=saved;
    setTrip(saved);
    setHistory(all => [saved, ...all.filter(item => item.id !== saved.id)]);
    if(isNew)setParams(current => current.get('trip') === saved.id ? current : new URLSearchParams(saved.planId ? { plan: saved.planId, trip: saved.id } : { trip: saved.id }), { replace: true });
  }, [setParams]);
  const planStart=plan?.plan.settings.startDate;
  const shortDate=planStart?new Date(`${planStart}T12:00:00`).toLocaleDateString(locale,{day:'numeric',month:'short'}):'';
  const returnPlanId=plan?.id??trip?.planId;
  const listOptions=<>
    {plans.length>0&&<label className="mb-3 block text-sm font-medium">{t('List source')}
      <select className="mt-1 min-h-12 w-full rounded-lg border border-primary/20 bg-background px-3" value={plan?.id??trip?.planId??''} onChange={event=>setParams(event.target.value?{plan:event.target.value}:{manual:'1'})}>
        <option value="">{t('Additional products')}</option>
        {plans.map(item=><option key={item.id} value={item.id}>{t('Meal planner')} · {new Date(`${item.startDate}T12:00:00`).toLocaleDateString(locale,{day:'numeric',month:'long'})}</option>)}
      </select>
    </label>}
    {plan&&<p className="mb-2 text-sm text-primary/60">{t('Meals: {count}',{count:plan.plan.slots.filter(slot=>slot.recipe&&!slot.skipped).length})}</p>}
    {returnPlanId&&<Link className="block min-h-12 py-3 text-sm font-semibold underline" to={`/MealPlanner?plan=${encodeURIComponent(returnPlanId)}`}>{t('Back to meal plan')}</Link>}
  </>;
  if (!loading && plan && !trip && isSimplePlan(plan)) return <SimplePlanShopping key={plan.id} initial={plan} showManualLink={!planId} />;
  return <div className="shopping-list-workspace mx-auto max-w-4xl space-y-3 px-4 py-4 text-primary">
    <header className="flex min-h-11 items-center justify-between gap-2">
      <h1 className="min-w-0 text-xl font-bold sm:text-2xl">{t(plan||trip?'Shopping list':'Shopping List')}</h1>
      <div className="flex shrink-0 items-center gap-2"><span className="text-xs text-primary/60">{shortDate}</span>
        {!trip&&!loading&&(plan||typeof manual!=='function')&&(plans.length>0||plan)&&<PlannerMenu modal label={t('List options')}>{listOptions}</PlannerMenu>}
      </div>
    </header>
    {error && <div role="alert" className="rounded-lg bg-amber-50 p-3">{error}<button className={`${button} ml-2`} disabled={loading} onClick={() => setReload(value => value + 1)}>{t('Refresh')}</button></div>}
    {loading ? <p role="status">{t('Loading shopping list...')}</p> : plan ? <PlanShoppingWorkspace key={plan.id} plan={plan} trip={trip ?? undefined} onSaved={savePlan} onTripSaved={saveTrip} listOptions={listOptions} />
      : trip ? <ShoppingTripPanel key={trip.id} trip={trip} onSaved={saveTrip} extraMenuItems={listOptions} />
      : !error || (!planId && !tripId) || manualOnly ? <>{typeof manual==='function'?manual(listOptions):manual}</> : null}
    {!loading && <>
      {!plan && <ShoppingOffers planId={trip?.planId} />}
      <PlannerDisclosure title={t('Shopping history')}>
        {history.length === 0 && <p className="py-2 text-sm">{t('No previous shopping lists.')}</p>}
        {history.map(item => <button key={item.id} className={`${button} mr-2 mt-2`} onClick={() => setParams(item.planId ? { plan: item.planId, trip: item.id } : { trip: item.id })}>{new Date(item.createdAt).toLocaleDateString(locale)} · {t(item.status === 'COMPLETED' ? 'Shopping completed' : 'Shopping list')}</button>)}
      </PlannerDisclosure>
    </>}
  </div>;
}
