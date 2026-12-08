import { useEffect, useState, type FormEvent } from 'react';
import { useLanguage } from '../context/languageContext';
import { useOffersAccessStatus } from '../context/offersAccessContext';
import { getShoppingPreferences, localDateInput, type MealType, type PlanSettings, type PlanStore } from '../lib/mealPlans';
import { promotionOffers, type OfferSelectionDraft } from '../lib/offerSelection';
import type { CatalogOffer } from '../lib/planPricing';
import { watchOffers } from '../lib/watchOffers';
import { clearIntent, durableIntent } from '../lib/weekCycle';
import OfferPicker from './OfferPicker';
import SimplePlanSteps from './SimplePlanSteps';

const mealTypes = { BREAKFAST: 'Breakfast', LUNCH: 'Lunch', DINNER: 'Dinner' } as const;
const field = 'mt-1 min-h-11 w-full rounded-lg border border-primary/20 bg-white px-3 py-2';
const button = 'min-h-12 rounded-xl bg-primary px-6 py-3 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-50';
type OfferResult = { key: string; offers: CatalogOffer[]; failed: boolean };
type StartBody = Omit<PlanSettings, 'requestId'>;

function pendingStart(scope: string): PlanSettings | null {
  try {
    const saved = JSON.parse(localStorage.getItem(`recipeai-cycle-intent:${scope}`) ?? 'null') as
      { requestId: string; body: StartBody } | null;
    return saved?.body && saved.requestId ? { ...saved.body, requestId: saved.requestId } : null;
  } catch { return null; }
}

export default function SimplePlanStart({ scope, userId, startHint, offerSelection, busy, onCreate, onDraftChange }: {
  scope: string; userId?: number; startHint?: string; offerSelection?: OfferSelectionDraft; busy: boolean;
  onCreate: (settings: PlanSettings) => Promise<unknown>; onDraftChange: (dirty: boolean) => void;
}) {
  const { t } = useLanguage();
  const access = useOffersAccessStatus();
  const today = localDateInput();
  const carried = offerSelection?.userId === userId && offerSelection?.shoppingDate && offerSelection.shoppingDate >= today ? offerSelection : undefined;
  const firstPossibleDay = carried?.shoppingDate ?? today;
  const [startDate, setStartDate] = useState(() => startHint && startHint >= firstPossibleDay ? startHint : firstPossibleDay);
  const [dayCount, setDayCount] = useState(7);
  const [servings, setServings] = useState(2);
  const [meals, setMeals] = useState<MealType[]>(['LUNCH', 'DINNER']);
  const [maxMinutes, setMaxMinutes] = useState(45);
  const [store, setStore] = useState<PlanStore>(carried?.stores[0] ?? 'LIDL');
  const [shoppingDate, setShoppingDate] = useState(carried?.shoppingDate ?? today);
  const [loyalty, setLoyalty] = useState<PlanStore[]>(carried?.loyaltyStores ?? []);
  const [selected, setSelected] = useState<string[]>(carried?.selectedOffers ?? []);
  const [confirmed, setConfirmed] = useState<string[]>(carried?.confirmedCouponOffers ?? []);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [result, setResult] = useState<OfferResult | null>(null);
  const [unfinished, setUnfinished] = useState(() => pendingStart(scope));
  const recovering = unfinished !== null;
  const key = `${store}/${shoppingDate}`;
  const offers = access && result?.key === key ? result.offers : [];
  const offersLoading = access === null || (access && result?.key !== key);

  useEffect(() => {
    if (recovering) return;
    let active = true;
    void getShoppingPreferences().then(saved => {
      if (!active || !saved) return;
      setDayCount(saved.dayCount);
      setServings(saved.servings);
      setMeals(saved.mealTypes);
      setMaxMinutes(saved.maxMinutes);
      if (!carried) setLoyalty(saved.shopping?.loyaltyStores ?? []);
    }).catch(() => undefined).finally(() => { if (active) setPreferencesReady(true); });
    return () => { active = false; };
  }, [carried, recovering]);

  useEffect(() => {
    if (!access || recovering) return;
    const request = new AbortController();
    void watchOffers([store], shoppingDate, response => {
      const failed = response.sourceStatus === 'LIVE_LEAFLET_FETCH_FAILED'
        || response.sourceStatus === 'LIVE_LEAFLET_REVIEW_REQUIRED'
        || response.sourceStatus === 'LIVE_FETCH_INCOMPLETE'
        || response.sourceStatus === 'LIVE_LEAFLET_PARTIAL';
      if (response.sourceStatus !== 'LIVE_REFRESHING' || response.offers.length) {
        setResult({ key, offers: promotionOffers(response.offers), failed });
      }
    }, request.signal).catch(() => {
      if (!request.signal.aborted) setResult({ key, offers: [], failed: true });
    });
    return () => request.abort();
  }, [access, key, recovering, shoppingDate, store]);

  function changeCatalog() {
    setResult(null);
    setSelected([]);
    setConfirmed([]);
  }

  async function create(settings: PlanSettings) {
    await onCreate(settings);
    setUnfinished(pendingStart(scope));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!meals.length || busy) return;
    const withPromotions = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') !== 'skip' && offers.length > 0;
    const selectedOffers = withPromotions ? selected.filter(id => offers.some(offer => offer.id === id)) : [];
    const body: StartBody = {
      startDate, dayCount, servings, mealTypes: meals, locale: 'pl',
      stores: [store], maxMinutes, budget: null, budgetMode: 'NONE',
      planningMode: withPromotions ? 'PROMOTIONS_FIRST' : 'PRACTICAL',
      shopping: {
        shoppingDate: withPromotions ? shoppingDate : null,
        maxStores: 1, allowRepeats: false, loyaltyStores: loyalty.filter(entry => entry === store),
        selectedOffers, confirmedCouponOffers: confirmed.filter(id => selectedOffers.includes(id)),
      },
    };
    let intent;
    try { intent = durableIntent(scope, body); }
    catch {
      clearIntent(scope);
      intent = durableIntent(scope, body);
    }
    void create({ ...intent.body, requestId: intent.requestId });
  }

  const offersFailed = access && result?.key === key && result.failed;
  const hasOffers = offers.length > 0;
  if (unfinished) return <>
    <SimplePlanSteps step="Promotions" />
    <section className="rounded-2xl bg-secondary/60 p-5 sm:p-7">
      <h2 className="text-xl font-bold">{t('Finish starting the meal plan')}</h2>
      <p className="mb-4 mt-2 text-sm text-primary/75">{t('Pick up where you left off with the choices you already made.')}</p>
      <button type="button" className={button} disabled={busy} onClick={() => void create(unfinished)}>
        {t(busy ? 'Starting your meal plan…' : 'Continue planning')}
      </button>
    </section>
  </>;
  return <form onSubmit={submit} onChange={() => onDraftChange(true)}>
    <SimplePlanSteps step="Promotions" />
    <fieldset disabled={busy || !preferencesReady} className="min-w-0">
      <section className="rounded-2xl border border-primary/10 bg-accent/12 px-4 py-5 sm:rounded-3xl sm:p-7" aria-labelledby="simple-offers-title">
        <div className="mb-4 sm:mb-5">
          <h2 id="simple-offers-title" className="text-2xl font-bold tracking-tight sm:text-3xl">{t('Current promotions')}</h2>
          <p className="mt-1.5 max-w-lg text-sm text-primary/75">{t('Select products you want to use, or let us pick from the available offers.')}</p>
        </div>
        {offersLoading ? <p role="status" className="text-sm">{t('Loading offers...')}</p>
          : offers.length ? <OfferPicker key={key} compact offers={offers} stores={[store]} loyaltyStores={loyalty}
            selected={selected.filter(id => offers.some(offer => offer.id === id))} confirmed={confirmed} onSelected={setSelected}
            onConfirmed={setConfirmed} onLoyaltyChange={setLoyalty} />
          : <p role="status" className="rounded-xl bg-white/80 p-3 text-sm">{t(offersFailed
            ? 'Offers unavailable. You can still plan your week.' : 'No current verified offers. You can still plan your week.')}</p>}
      </section>
      <details className="my-4 rounded-2xl border border-primary/15 bg-white px-4 sm:px-5"
        onInvalidCapture={event => { event.currentTarget.open = true; }}>
        <summary className="min-h-12 cursor-pointer py-3 text-sm font-semibold">
          {t('Plan settings')}{dayCount > 0 && servings > 0 && <span className="ml-1 font-normal text-primary/70">
            · {t('{count} days', { count: dayCount })} · {t('{count} people', { count: servings })}
          </span>}
        </summary>
        <div className="grid gap-3 pb-5 text-sm sm:grid-cols-3">
          <label>{t('Start date')}<input className={field} type="date" min={shoppingDate > today ? shoppingDate : today} value={startDate} required onChange={event => setStartDate(event.target.value)} /></label>
          <label>{t('Number of days')}<input className={field} type="number" min={1} max={7} value={dayCount || ''} required onChange={event => setDayCount(event.target.valueAsNumber)} /></label>
          <label>{t('People')}<input className={field} type="number" min={1} max={100} value={servings || ''} required onChange={event => setServings(event.target.valueAsNumber)} /></label>
          {access && <>
            <label>{t('Store')}<select className={field} value={store} onChange={event => { changeCatalog(); setStore(event.target.value as PlanStore); }}>
              <option value="LIDL">Lidl</option><option value="BIEDRONKA">Biedronka</option>
            </select></label>
            <label>{t('Shopping date')}<input className={field} type="date" min={today} max={localDateInput(7)} value={shoppingDate} required
              onChange={event => {
                if (!event.target.value) return;
                changeCatalog();
                setShoppingDate(event.target.value);
                if (startDate < event.target.value) setStartDate(event.target.value);
              }} /></label>
          </>}
          <fieldset className="sm:col-span-3">
            <legend className="font-semibold">{t('Meals to plan')}</legend>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(mealTypes) as MealType[]).map(type => <label key={type} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-primary/15 px-3">
                <input type="checkbox" checked={meals.includes(type)} onChange={event => setMeals(current =>
                  event.target.checked ? [...current, type] : current.filter(meal => meal !== type))} />{t(mealTypes[type])}
              </label>)}
            </div>
            {!meals.length && <p role="alert" className="mt-2 text-red-700">{t('Choose at least one meal to plan.')}</p>}
          </fieldset>
        </div>
      </details>
      <div className="simple-plan-actions flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
        {hasOffers && <button className={`${button} w-full sm:w-auto`} type="submit" disabled={!meals.length}>
          {t(busy ? 'Starting your meal plan…' : 'Build meal plan')}
        </button>}
        <button className={hasOffers ? 'min-h-11 px-2 text-sm font-semibold underline disabled:opacity-50' : `${button} w-full sm:w-auto`}
          type="submit" value="skip" disabled={!meals.length}>
          {t(busy && !hasOffers ? 'Starting your meal plan…' : 'Plan without promotions')}
        </button>
      </div>
    </fieldset>
  </form>;
}
