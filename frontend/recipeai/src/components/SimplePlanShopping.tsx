import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../context/languageContext';
import { useOffersAccess } from '../context/offersAccessContext';
import useShoppingScrollAnchor from '../hooks/useShoppingScrollAnchor';
import useSimplePlanChecklist from '../hooks/useSimplePlanChecklist';
import { formatPlanDateRange, localDateInput, type MealPlan, type PlanShopping } from '../lib/mealPlans';
import { promotionOffers } from '../lib/offerSelection';
import { quoteMealPlan, type PlanQuote } from '../lib/planPricing';
import { shoppingQuantity } from '../lib/shoppingQuantity';
import { shoppingSection } from '../lib/shoppingSections';
import PlannerMenu from './PlannerMenu';
import SimplePlanSteps from './SimplePlanSteps';

type ShoppingItem = PlanShopping['items'][number];
type Undo = { key: string; name: string; checked: boolean };

const menuItem = 'block min-h-11 w-full rounded-lg px-3 py-3 text-left text-sm font-semibold hover:bg-primary/5 disabled:opacity-40';
const listStyle = 'divide-y divide-primary/10';

export default function SimplePlanShopping({ initial, sourceSelector }: { initial: MealPlan; sourceSelector: ReactNode }) {
  const { t, locale } = useLanguage();
  const offersAvailable = useOffersAccess();
  const { snapshot, pricingPlan, checkedKeys, pending, planning, loading, loadError, checkError, refresh, check } = useSimplePlanChecklist(initial.id);
  const [quote, setQuote] = useState<{ plan: MealPlan; result: PlanQuote } | null>(null);
  const [undo, setUndo] = useState<Undo | null>(null);
  const rememberRow = useShoppingScrollAnchor();
  const basket = useRef<HTMLDetailsElement>(null);
  const checklist = useRef<HTMLDivElement>(null);
  const focusAfterMove = useRef<{ key: string | undefined; previous: HTMLElement } | null>(null);
  const plan = snapshot?.plan ?? initial;

  useEffect(() => {
    if (!pricingPlan || !offersAvailable || pricingPlan.plan.settings.planningMode !== 'PROMOTIONS_FIRST') return;
    const options = pricingPlan.plan.settings.shopping;
    const today = localDateInput();
    const date = options?.shoppingDate && options.shoppingDate > today ? options.shoppingDate : today;
    let active = true;
    let expiry: number | undefined;
    void quoteMealPlan(pricingPlan, date, options?.loyaltyStores ?? []).then(result => {
      if (!active || !(Date.parse(result.expiresAt) > Date.now())) return;
      setQuote({ plan: pricingPlan, result });
      expiry = window.setTimeout(() => setQuote(null), Math.max(0, Date.parse(result.expiresAt) - Date.now()));
    }).catch(() => undefined);
    return () => { active = false; window.clearTimeout(expiry); };
  }, [pricingPlan, offersAvailable]);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), 6000);
    return () => window.clearTimeout(timer);
  }, [undo]);

  useLayoutEffect(() => {
    const move = focusAfterMove.current;
    focusAfterMove.current = null;
    if (!move || move.previous.isConnected || document.activeElement !== document.body) return;
    const target = Array.from(checklist.current?.querySelectorAll<HTMLElement>('[data-shopping-line]') ?? [])
      .find(row => row.dataset.shoppingLine === move.key)?.querySelector('input');
    const fallback = checklist.current?.querySelector<HTMLInputElement>(':scope > section input')
      ?? basket.current?.querySelector<HTMLElement>('summary');
    (target && !target.closest('details:not([open])') ? target : fallback)?.focus({ preventScroll: true });
  });

  function toggle(item: ShoppingItem, checked: boolean, input: HTMLInputElement) {
    rememberRow(item.key);
    if (input === document.activeElement) {
      const row = input.closest('li');
      const neighbour = row?.nextElementSibling ?? row?.previousElementSibling;
      focusAfterMove.current = { key: neighbour?.getAttribute('data-shopping-line') ?? (checked ? undefined : item.key), previous: input };
    }
    check({ key: item.key, checked });
    setUndo({ key: item.key, name: item.name, checked: !checked });
  }

  const rows: Record<ReturnType<typeof shoppingSection>, ShoppingItem[]> = { buy: [], review: [], home: [], basket: [] };
  for (const item of snapshot?.shopping.items ?? []) {
    const section = shoppingSection(item.amount, item.needsReview);
    rows[section !== 'home' && checkedKeys.has(item.key) ? 'basket' : section].push(item);
  }

  const remaining = rows.buy.length + rows.review.length;
  const total = remaining + rows.basket.length;
  const mealCount = plan.plan.slots.filter(slot => slot.recipe && !slot.skipped).length;
  const range = formatPlanDateRange(plan, locale);
  const canCheck = !loading && !loadError;
  const canUndo = undo && canCheck && checkedKeys.has(undo.key) !== undo.checked
    && snapshot?.shopping.items.some(item => item.key === undo.key);
  const activeQuote = offersAvailable && quote && quote.plan === pricingPlan && Date.parse(quote.result.expiresAt) > Date.now() ? quote.result : null;
  const priced = new Map(activeQuote?.baskets.find(basket => basket.option === plan.plan.settings.stores[0])?.items.map(item => [item.key, item]));
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: 'PLN' });

  function renderItems(items: ShoppingItem[], section: keyof typeof rows) {
    return <ul className={listStyle}>
      {items.map(item => {
        const checked = section === 'basket';
        const atHome = section === 'home';
        const price = item.needsReview ? undefined : priced.get(item.key);
        const promotion = price?.offer && price.cost !== null && promotionOffers([price.offer]).length ? price.offer : null;
        const amount = atHome ? item.usedFromFridge : item.amount;
        const quantity = shoppingQuantity(amount, item.unit, locale);
        const description = item.needsReview || amount === null ? amount && quantity
          ? t('Up to {quantity}', { quantity }) : t('Check quantity') : quantity;
        const row = <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className={`min-w-0 [overflow-wrap:anywhere] font-semibold ${checked ? 'text-primary/65 line-through' : ''}`}>{item.name}</span>
            {description && <span className={`rounded-md px-2 py-0.5 text-sm font-semibold tabular-nums ${section === 'review' ? 'bg-accent/25' : 'bg-secondary'}`}>{description}</span>}
          </span>
          {promotion && price?.cost != null && <span className="mt-1.5 block text-xs text-primary/75">
            {promotion.details.store === 'LIDL' ? 'Lidl' : 'Biedronka'} · {money.format(price.cost)} · {shoppingQuantity(price.purchasedAmount, price.unit ?? item.unit, locale)}
            {promotion.details.conditions && <span className="mt-0.5 block">{promotion.details.conditions}</span>}
          </span>}
        </span>;

        return <li key={item.key} data-shopping-line={item.key} aria-busy={pending.some(change => change.key === item.key) || undefined}>
          {atHome ? <div className="flex px-4 py-3 sm:px-5">{row}</div>
            : <label className="flex min-h-14 cursor-pointer items-start gap-3 px-4 py-3.5 hover:bg-secondary/65 sm:px-5">
              <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" aria-label={item.name} checked={checked}
                disabled={!canCheck} onChange={event => toggle(item, event.target.checked, event.currentTarget)} />
              {row}
            </label>}
        </li>;
      })}
    </ul>;
  }

  function refreshList() {
    setUndo(null);
    refresh();
  }

  return <section className="planner mx-auto max-w-4xl px-4 pb-16 pt-5 text-primary sm:pt-8">
    <header className="mb-4">
      <Link to={`/MealPlanner?plan=${encodeURIComponent(plan.id)}`}
        className="mb-1 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold hover:underline">
        <span aria-hidden="true">←</span> {t('Back to meal plan')}
      </Link>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('Shopping list')}</h1>
          {range && <p className="mt-1 text-sm text-primary/70">{range} · {t('Meals: {count}', { count: mealCount })}</p>}
        </div>
        <PlannerMenu modal label={t('List options')}>
          {sourceSelector}
          <button type="button" className={menuItem} disabled={loading || pending.length > 0} onClick={refreshList}>{t('Refresh')}</button>
          <Link className={menuItem} to="/ShoppingList?manual=1">{t('Manual list and history')}</Link>
        </PlannerMenu>
      </div>
    </header>
    <SimplePlanSteps step="To buy" />

    {loadError && !checkError && <div role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">
      {t('Could not load this shopping list. Refresh and try again.')}
      <button type="button" className="ml-3 min-h-11 font-semibold underline" onClick={refreshList}>{t('Refresh')}</button>
    </div>}
    {loading && <p role="status" className="mb-4 rounded-2xl border border-primary/12 bg-secondary/60 p-4 text-sm">
      {t(planning ? 'Your shopping list will be ready when meal planning finishes.' : 'Loading shopping list...')}
    </p>}
    {checkError && <div role="alert" className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">
      {t('Could not save this check. Try again.')}
      <button type="button" className="ml-3 min-h-11 font-semibold underline" disabled={loading || pending.length > 0} onClick={refreshList}>{t('Refresh')}</button>
    </div>}

    {snapshot && <div ref={checklist} className="space-y-4 sm:space-y-5">
      {total > 0 ? <div className="rounded-2xl border border-accent/50 bg-accent/15 px-4 py-4 sm:px-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1" role="status">
          <p className="font-bold">{remaining ? t('{count} left', { count: remaining }) : t('All items checked')}</p>
          <div className="text-right text-sm tabular-nums text-primary/75">
            <p>{t('{count} of {total} checked', { count: rows.basket.length, total })}</p>
            <p className="min-h-4 text-xs">{pending.length > 0 ? t('Saving change…') : null}</p>
          </div>
        </div>
        <progress className="mt-3 block h-2 w-full overflow-hidden rounded-full bg-white accent-primary
          [&::-moz-progress-bar]:rounded-full [&::-moz-progress-bar]:bg-primary
          [&::-webkit-progress-bar]:rounded-full [&::-webkit-progress-bar]:bg-white
          [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-primary"
          aria-label={t('Shopping progress')} value={rows.basket.length} max={total} />
      </div> : <p className="rounded-2xl border border-primary/12 bg-secondary/60 p-5 text-sm">
        {t(mealCount > 0 ? 'Nothing to buy for this meal plan.' : 'Add a meal to see what to buy.')}
      </p>}

      {rows.buy.length > 0 && <section aria-labelledby="simple-shopping-buy" className="rounded-2xl border border-primary/12 bg-white shadow-sm">
        <h2 id="simple-shopping-buy" className="border-b border-primary/10 px-4 py-3 font-bold sm:px-5">{t('To buy')}</h2>
        {renderItems(rows.buy, 'buy')}
      </section>}

      {rows.review.length > 0 && <section aria-labelledby="simple-shopping-review" className="rounded-2xl border border-accent/50 bg-white shadow-sm">
        <div className="border-b border-primary/10 bg-accent/10 px-4 py-3 sm:px-5">
          <h2 id="simple-shopping-review" className="font-bold">{t('Check at home')}</h2>
          <p className="mt-1 text-sm text-primary/75">{t('Check stock and units before deciding how much to buy.')}</p>
        </div>
        {renderItems(rows.review, 'review')}
      </section>}

      {rows.basket.length > 0 && <details ref={basket} className="rounded-2xl border border-primary/12 bg-white">
        <summary className="min-h-12 cursor-pointer px-4 py-3 font-semibold sm:px-5">{t('Checked items')} ({rows.basket.length})</summary>
        <div className="border-t border-primary/10">{renderItems(rows.basket, 'basket')}</div>
      </details>}

      {rows.home.length > 0 && <details className="rounded-2xl border border-primary/12 bg-white">
        <summary className="min-h-12 cursor-pointer px-4 py-3 font-semibold sm:px-5">{t('At home')} ({rows.home.length})</summary>
        <div className="border-t border-primary/10">{renderItems(rows.home, 'home')}</div>
      </details>}
    </div>}

    {undo && canUndo && <div className="fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-sm items-center gap-3 rounded-xl bg-primary px-4 text-sm text-white shadow-lg">
      <span className="min-w-0 flex-1 truncate" role="status">{undo.name}</span>
      <button type="button" className="min-h-11 font-semibold underline" onClick={event => {
        const { key, checked } = undo;
        focusAfterMove.current = { key, previous: event.currentTarget };
        check({ key, checked });
        setUndo(null);
      }}>{t('Undo')}</button>
      <button type="button" className="min-h-11 min-w-8 text-xl" aria-label={t('Close')} onClick={() => setUndo(null)}>×</button>
    </div>}
  </section>;
}
