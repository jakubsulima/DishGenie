import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../context/languageContext';
import { useOffersAccess } from '../context/offersAccessContext';
import { checkPlanShopping, getMealPlan, getWeekGeneration, isSlotGenerating, localDateInput, type MealPlan, type PlanShopping } from '../lib/mealPlans';
import { promotionOffers } from '../lib/offerSelection';
import { quoteMealPlan, type PlanQuote } from '../lib/planPricing';
import { shoppingQuantity } from '../lib/shoppingQuantity';
import { shoppingPreview } from '../lib/weekCycle';
import SimplePlanSteps from './SimplePlanSteps';

type ShoppingItem = PlanShopping['items'][number];

async function loadPlanAfterGeneration(id: string) {
  const job = await getWeekGeneration(id);
  if (job?.status === 'QUEUED' || job?.status === 'RUNNING') return null;
  const plan = await getMealPlan(id);
  return plan.plan.slots.some(isSlotGenerating) ? null : plan;
}

export default function SimplePlanShopping({ initial, showManualLink = false }: { initial: MealPlan; showManualLink?: boolean }) {
  const { t, locale } = useLanguage();
  const offersAvailable = useOffersAccess();
  const [plan, setPlan] = useState(initial);
  const [shopping, setShopping] = useState<PlanShopping | null>(null);
  const [quote, setQuote] = useState<PlanQuote | null>(null);
  const [planning, setPlanning] = useState(false);
  const [initialError, setInitialError] = useState(false);
  const [checkError, setCheckError] = useState(false);
  const [pending, setPending] = useState<{ key: string; checked: boolean } | null>(null);
  const [retry, setRetry] = useState(0);
  const working = useRef(false);
  const mounted = useRef(false);
  const id = initial.id;
  const shoppingReady = shopping !== null;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    const load = async () => {
      try {
        const current = await loadPlanAfterGeneration(id);
        if (!active) return;
        if (!current) {
          setPlanning(true);
          setShopping(null);
          timer = window.setTimeout(() => void load(), 2500);
          return;
        }
        const list = await shoppingPreview(id);
        if (!active) return;
        setPlan(current);
        setShopping(list);
        setPlanning(false);
      } catch {
        if (active) setInitialError(true);
      }
    };
    void load();
    return () => { active = false; window.clearTimeout(timer); };
  }, [id, retry]);

  useEffect(() => {
    if (!shoppingReady || !offersAvailable || initial.plan.settings.planningMode !== 'PROMOTIONS_FIRST') return;
    const options = initial.plan.settings.shopping;
    const today = localDateInput();
    const date = options?.shoppingDate && options.shoppingDate > today ? options.shoppingDate : today;
    let active = true;
    let expiry: number | undefined;
    void quoteMealPlan(initial, date, options?.loyaltyStores ?? []).then(result => {
      if (!active || !(Date.parse(result.expiresAt) > Date.now())) return;
      setQuote(result);
      expiry = window.setTimeout(() => setQuote(null), Math.max(0, Date.parse(result.expiresAt) - Date.now()));
    }).catch(() => undefined);
    return () => { active = false; window.clearTimeout(expiry); };
  }, [initial, offersAvailable, shoppingReady]);

  async function check(item: ShoppingItem, checked: boolean) {
    if (working.current) return;
    working.current = true;
    setCheckError(false);
    setPending({ key: item.key, checked });
    try {
      const saved = await checkPlanShopping(plan, item.key, checked);
      if (mounted.current) {
        setPlan(saved);
        setShopping(saved.plan.shopping);
      }
    } catch {
      // The response can be lost after saving. Reload the server's confirmed state before retrying.
      try {
        const current = await loadPlanAfterGeneration(id);
        if (!mounted.current) return;
        if (!current) {
          setPlanning(true);
          setShopping(null);
          setRetry(value => value + 1);
          return;
        }
        const list = await shoppingPreview(id);
        if (mounted.current) {
          setPlan(current);
          setShopping(list);
          setCheckError(list.checkedKeys.includes(item.key) !== checked);
        }
      } catch {
        if (mounted.current) setCheckError(true);
      }
    } finally {
      working.current = false;
      if (mounted.current) setPending(null);
    }
  }

  const checkedKeys = new Set(shopping?.checkedKeys);
  if (pending) {
    if (pending.checked) checkedKeys.add(pending.key);
    else checkedKeys.delete(pending.key);
  }

  function renderItems(items: ShoppingItem[]) {
    const priced = offersAvailable && quote && Date.parse(quote.expiresAt) > Date.now()
      ? quote.baskets.find(basket => basket.option === initial.plan.settings.stores[0])?.items : undefined;
    const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'PLN' });
    return <ul className="divide-y divide-primary/10 overflow-hidden rounded-2xl border border-primary/12 bg-white">
      {items.map(item => {
        const checked = checkedKeys.has(item.key);
        const price = item.needsReview ? undefined : priced?.find(row => row.key === item.key && row.cost !== null);
        const promotion = price?.offer && promotionOffers([price.offer]).length ? price.offer : null;
        const quantity = shoppingQuantity(item.amount, item.unit, locale);
        return <li key={item.key}>
          <label aria-busy={pending?.key === item.key || undefined} className={`flex min-h-14 cursor-pointer items-start gap-3 px-4 py-3.5 hover:bg-secondary/45 sm:px-5 ${checked ? 'bg-secondary/35' : ''}`}>
            <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" aria-label={item.name} checked={checked}
              aria-disabled={pending !== null || undefined} onChange={event => void check(item, event.target.checked)} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <span className={`min-w-0 break-words font-semibold ${checked ? 'text-primary/65 line-through' : ''}`}>{item.name}</span>
                <span className="text-sm font-semibold tabular-nums text-primary/80">{item.needsReview
                  ? quantity && item.amount ? t('Up to {quantity}', { quantity }) : t('Check quantity')
                  : quantity}</span>
              </span>
              {promotion && price?.cost !== null && price?.cost !== undefined && <span className="mt-1 block text-xs text-primary/75">
                {promotion.details.store === 'LIDL' ? 'Lidl' : 'Biedronka'} · {money.format(price.cost)} · {shoppingQuantity(price.purchasedAmount, price.unit ?? item.unit, locale)}
                {promotion.details.conditions && <span className="mt-0.5 block">{promotion.details.conditions}</span>}
              </span>}
            </span>
          </label>
        </li>;
      })}
    </ul>;
  }

  const toBuy = shopping?.items.filter(item => !item.needsReview && item.amount !== null && item.amount > 0) ?? [];
  const review = shopping?.items.filter(item => item.needsReview || item.amount === null) ?? [];
  const total = toBuy.length + review.length;
  const checked = [...toBuy, ...review].filter(item => checkedKeys.has(item.key)).length;
  const hasMeals = plan.plan.slots.some(slot => slot.recipe && !slot.skipped);
  return <section className="planner mx-auto max-w-4xl px-4 pb-10 pt-5 text-primary sm:pt-8">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('To buy')}</h1>
      <Link to={`/MealPlanner?plan=${encodeURIComponent(id)}`} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-1 text-sm font-semibold hover:underline">
        <span aria-hidden="true">←</span> {t('Back to meal plan')}
      </Link>
    </div>
    <SimplePlanSteps step="To buy" />
    {initialError ? <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">
      {t('Could not load this shopping list. Refresh and try again.')}
      <button type="button" className="ml-3 min-h-11 font-semibold underline" onClick={() => { setInitialError(false); setRetry(value => value + 1); }}>{t('Refresh')}</button>
    </p> : !shopping ? <p role="status">{t(planning
      ? 'Your shopping list will be ready when meal planning finishes.' : 'Loading shopping list...')}</p> : <>
      {checkError && <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">{t('Could not save this check. Try again.')}</p>}
      {total > 0 && <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-accent/12 px-4 py-3 sm:px-5">
        <p role="status" className="text-sm font-semibold">{t('{count} of {total} checked', { count: checked, total })}</p>
        <progress className="h-2 w-24 accent-primary sm:w-40" aria-label={t('Shopping progress')} value={checked} max={total} />
      </div>}
      {toBuy.length > 0 && renderItems(toBuy)}
      {review.length > 0 && <section className="mt-5 space-y-2" aria-labelledby="simple-shopping-review">
        <h2 id="simple-shopping-review" className="font-bold">{t('Check at home')}</h2>
        {renderItems(review)}
      </section>}
      {total === 0 && <p className="rounded-2xl bg-secondary/60 p-5 text-sm">{t(hasMeals
        ? 'Nothing to buy for this meal plan.' : 'Add a meal to see what to buy.')}</p>}
    </>}
    {showManualLink && <Link className="mt-5 inline-flex min-h-11 items-center text-sm font-semibold underline" to="/ShoppingList?manual=1">{t('Manual list and history')}</Link>}
  </section>;
}
