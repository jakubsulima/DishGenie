import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../context/languageContext';
import { useFridge } from '../context/fridgeContext';
import { useOffersAccess } from '../context/offersAccessContext';
import { acceptMealPlan, checkPlanShopping, getMealPlan, getWeekGeneration, isSlotGenerating, refreshPlanShopping, replanFromOffers, type MealPlan, type PlanShopping } from '../lib/mealPlans';
import { confirmInventoryReview, cycleResources, pendingManual, prepareTrip, shoppingPreview, type CycleResources, type ShoppingTrip } from '../lib/weekCycle';
import { cycleError } from '../lib/cycleErrors';
import { captureEvent } from '../lib/posthog';
import ShoppingTripPanel from './ShoppingTripPanel';
import PlanShoppingGroups from './PlanShoppingGroups';
import MealPlanPricing from './MealPlanPricing';
import MealPlanOffers from './MealPlanOffers';
import ShoppingOffers from './ShoppingOffers';
import PlannerDisclosure from './PlannerDisclosure';

export default function PlanShoppingWorkspace({ plan, trip, onSaved, onTripSaved, listOptions }: {
  plan: MealPlan;
  trip?: ShoppingTrip;
  onSaved: (plan: MealPlan) => void;
  onTripSaved: (trip: ShoppingTrip) => void;
  listOptions?: ReactNode;
}) {
  const { t } = useLanguage();
  const { refreshFridgeItems } = useFridge();
  const offersAvailable = useOffersAccess();
  const navigate = useNavigate();
  const [shopping, setShopping] = useState<PlanShopping | null>(null);
  const [resources, setResources] = useState<CycleResources | null>(null);
  const [manual, setManual] = useState<{ id: number; name: string }[]>([]);
  const [selectedManual, setSelectedManual] = useState<number[]>([]);
  const [loading, setLoading] = useState(plan.plan.schemaVersion >= 4);
  const [planning, setPlanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [offersOpen, setOffersOpen] = useState(false);
  const [reload, setReload] = useState(0);
  const working = useRef(false);
  const mounted = useRef(true);
  const replanRequest = useRef({ version: -1, id: '' });
  const modern = plan.plan.schemaVersion >= 4;
  const disabled = busy || loading || plan.plan.slots.some(isSlotGenerating);
  const planned = plan.plan.slots.filter(slot => slot.recipe && !slot.skipped).length;
  const button = 'min-h-11 rounded-lg border border-primary/20 px-3 py-2 text-sm font-semibold disabled:opacity-40';
  const primary = 'min-h-11 rounded-lg bg-primary px-5 py-3 font-semibold text-white disabled:opacity-40';

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!modern) return;
    let ignore = false;
    let timer: number | undefined;
    setLoading(true);
    setPlanning(false);
    setError('');
    async function load() {
      try {
        const job = await getWeekGeneration(plan.id);
        const latest = await getMealPlan(plan.id);
        if (ignore) return;
        const generating = job?.status === 'QUEUED' || job?.status === 'RUNNING' || latest.plan.slots.some(isSlotGenerating);
        setPlanning(generating);
        if (generating) {
          timer = window.setTimeout(() => void load(), 2500);
          return;
        }
        if (latest.version > plan.version) {
          onSaved(latest);
          return;
        }
        const [preview, extras, stock] = await Promise.all([shoppingPreview(plan.id), pendingManual(), cycleResources(plan.id)]);
        if (ignore) return;
        setShopping(preview); setManual(extras); setResources(stock);
        setLoading(false);
      } catch {
        if (!ignore) {
          setError(t('Could not load the latest data. Refresh before confirming.'));
          setLoading(false);
          setPlanning(false);
        }
      }
    }
    void load();
    return () => { ignore = true; window.clearTimeout(timer); };
  }, [plan.id, plan.version, onSaved, modern, reload, t]);

  const run = async (operation: () => Promise<void>) => {
    if (working.current) return;
    working.current = true; setBusy(true); setError('');
    try { await operation(); }
    catch (failure) {
      if (mounted.current) {
        setError(cycleError(failure, t));
        try { const latest = await getMealPlan(plan.id); if (mounted.current) onSaved(latest); }
        catch { /* Keep the last confirmed plan and the visible error. */ }
      }
    } finally { working.current = false; if (mounted.current) setBusy(false); }
  };
  const savePlan = (saved: MealPlan) => { if (mounted.current) onSaved(saved); };
  const prepare = () => void run(async () => {
    const saved = await prepareTrip(plan, selectedManual);
    if (mounted.current) onTripSaved(saved);
  });

  return <div className="space-y-4">
    {error && <div role="alert" className="rounded-lg bg-amber-50 p-3">{error}
      <button type="button" className={`${button} ml-2`} disabled={busy || loading} onClick={() => void run(async () => { savePlan(await getMealPlan(plan.id)); setReload(value => value + 1); })}>{t('Refresh')}</button>
    </div>}
    {modern && <>
      {plan.plan.cycle?.inventoryReview && <p role="status" className="rounded-lg bg-amber-50 p-3">{t('Inventory needs checking after cooking without full stock confirmation.')}</p>}
      {Boolean(resources?.overlappingPlanIds.length) && <p role="status" className="rounded-lg bg-amber-50 p-3">{t('Another active week uses these stocks. Recalculate before shopping.')}</p>}
      {plan.plan.cycle?.inventoryReview && resources && <button className={button} disabled={disabled} onClick={() => void run(async () => savePlan(await confirmInventoryReview(plan, resources.inventoryFingerprint)))}>{t('I checked and corrected my fridge quantities')}</button>}
      {planning && <p role="status">{t('Your shopping list will be ready when meal planning finishes.')}</p>}
      {trip ? <ShoppingTripPanel key={trip.id} trip={trip} extraMenuItems={<>{listOptions}{trip.status !== 'COMPLETED' && <button className="block min-h-11 w-full rounded-lg px-3 py-2 text-left text-sm font-semibold disabled:opacity-40" disabled={disabled || Boolean(error)} onClick={prepare}>{t('Recalculate list')}</button>}</>}
        onSaved={saved => {
          onTripSaved(saved);
          if (saved.status === 'COMPLETED') {
            void refreshFridgeItems();
            void Promise.all([shoppingPreview(plan.id), cycleResources(plan.id)]).then(([preview, stock]) => {
              if (mounted.current) { setShopping(preview); setResources(stock); }
            }).catch(() => { if (mounted.current) setError(t('Could not load the latest data. Refresh before confirming.')); });
          }
        }} /> : loading ? !planning && <p role="status">{t('Loading shopping list...')}</p> : <>
        {!shopping?.items.length && !error && <p>{t('No ingredients to buy yet.')}</p>}
        {shopping && <PlanShoppingGroups plan={plan} shopping={shopping} disabled={disabled} readOnly />}
      </>}
      {(!trip || trip.status === 'COMPLETED') && <>
        {manual.length > 0 && <details><summary className="min-h-11 cursor-pointer py-2">{t('Additional products')}</summary>
          <fieldset disabled={disabled}><legend className="font-semibold">{t('Include pending additional products')}</legend>
            {manual.map(item => <label key={item.id} className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={selectedManual.includes(item.id)} onChange={event => setSelectedManual(all => event.target.checked ? [...all, item.id] : all.filter(id => id !== item.id))} /><span className="break-words">{item.name}</span></label>)}
          </fieldset>
        </details>}
        <button className={primary} disabled={disabled || Boolean(error) || (!planned && !selectedManual.length)} onClick={prepare}>{t(trip ? 'Buy missing items' : 'Start shopping')}</button>
      </>}
      <ShoppingOffers planId={plan.id} />
    </>}
    {!modern && <section aria-label={t('Shopping for this plan')} className="space-y-3">
      {plan.plan.shopping ? <>
        <button disabled={disabled} className={button} onClick={() => void run(async () => savePlan(await refreshPlanShopping(plan)))}>{t('Recalculate from fridge')}</button>
        <PlanShoppingGroups plan={plan} disabled={disabled} onCheck={(key, checked) => {
          if (working.current || !plan.plan.shopping) return;
          const shopping = plan.plan.shopping;
          const checkedKeys = checked ? [...shopping.checkedKeys, key] : shopping.checkedKeys.filter(item => item !== key);
          savePlan({ ...plan, plan: { ...plan.plan, shopping: { ...shopping, checkedKeys } } });
          void run(async () => {
            try { savePlan(await checkPlanShopping(plan, key, checked)); }
            catch (failure) { savePlan(plan); throw failure; }
          });
        }} onOpenMeal={slotId => navigate(`/MealPlanner?plan=${encodeURIComponent(plan.id)}#meal-slot-${slotId}`)} />
      </> : <>
        <p className="text-sm text-primary/70">{t('Accept these meals to create your checklist. Empty and skipped meals are excluded.')}</p>
        <button className={primary} disabled={disabled || !planned} onClick={() => void run(async () => {
          const saved = await acceptMealPlan(plan); savePlan(saved);
          captureEvent('meal_plan_accepted', { planId: saved.id, fullSlotCount: planned });
          captureEvent('meal_plan_shopping_list_created', { planId: saved.id, planVersion: saved.version, itemCount: saved.plan.shopping?.items.length ?? 0 });
        })}>{t('Accept plan and create shopping list')}</button>
      </>}
    </section>}
    {planned > 0 && <MealPlanPricing plan={plan} disabled={disabled} compact onSelected={onSaved} />}
    {!modern && offersAvailable && <PlannerDisclosure title={t('Offers and replanning')} onOpen={() => setOffersOpen(true)}>
      {offersOpen && <MealPlanOffers plan={plan} disabled={disabled} onReplan={() => void run(async () => {
        if (replanRequest.current.version !== plan.version) replanRequest.current = { version: plan.version, id: crypto.randomUUID() };
        await replanFromOffers(plan, replanRequest.current.id);
        if (mounted.current) navigate(`/MealPlanner?plan=${encodeURIComponent(plan.id)}`);
      })} />}
    </PlannerDisclosure>}
  </div>;
}
