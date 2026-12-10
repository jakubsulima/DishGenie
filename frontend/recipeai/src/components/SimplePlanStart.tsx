import SavedRecipePicker from './SavedRecipePicker';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useLanguage } from '../context/languageContext';
import { useOffersAccessStatus } from '../context/offersAccessContext';
import { getShoppingPreferences, localDateInput, type MealType, type PlanSettings, type PlanStore } from '../lib/mealPlans';
import { offerGroups, promotionOffers, type OfferSelectionDraft } from '../lib/offerSelection';
import { refreshStorePrices, type CatalogOffer, type LeafletImportSummary, type getOffers } from '../lib/planPricing';
import { watchOffers } from '../lib/watchOffers';
import { clearIntent, durableIntent } from '../lib/weekCycle';
import OfferPicker from './OfferPicker';
import SimplePlanSteps from './SimplePlanSteps';

const mealTypes = { BREAKFAST: 'Breakfast', LUNCH: 'Lunch', DINNER: 'Dinner' } as const;
const field = 'mt-1 min-h-11 w-full rounded-lg border border-primary/20 bg-white px-3 py-2';
const button = 'min-h-12 rounded-xl bg-primary px-6 py-3 text-sm font-bold text-white hover:bg-primary/90 disabled:opacity-50';
type OfferResult = { key: string; offers: CatalogOffer[]; failed: boolean; sourceStatus?: string; summary?: LeafletImportSummary | null };
type StartBody = Omit<PlanSettings, 'requestId'>;

function planningResult(key: string, response: Awaited<ReturnType<typeof getOffers>>): OfferResult {
  return {
    key, sourceStatus: response.sourceStatus, summary: response.importSummary ?? null,
    offers: promotionOffers(response.offers),
    failed: ['LIVE_LEAFLET_FETCH_FAILED', 'LIVE_LEAFLET_REVIEW_REQUIRED', 'LIVE_FETCH_INCOMPLETE',
      'LIVE_LEAFLET_PARTIAL', 'LIVE_REFRESHING'].includes(response.sourceStatus),
  };
}

function offerTerms(offer: CatalogOffer) {
  const details = Object.entries(offer.details).filter(([field]) => field !== 'verifiedAt' && field !== 'version');
  details.sort(([left], [right]) => left.localeCompare(right));
  return JSON.stringify([offer.ingredientKey, details]);
}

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
  const { t, locale } = useLanguage();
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
  const [picker, setPicker] = useState(false);
  const [savedMeals, setSavedMeals] = useState<{ key: string; name: string; date: string; mealType: MealType; recipeId: number; servings: number }[]>([]);
  const dates = Array.from({ length: Number.isFinite(dayCount) ? Math.min(7, Math.max(0, dayCount)) : 0 }, (_, index) => {
    const date = new Date(`${startDate}T12:00:00`); date.setDate(date.getDate() + index);
    return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  });
  const invalidSaved = savedMeals.some((row, index) => !dates.includes(row.date) || !meals.includes(row.mealType)
    || savedMeals.some((other, otherIndex) => otherIndex !== index && other.date === row.date && other.mealType === row.mealType));
  const availableMeals = dates.flatMap(date => meals.map(mealType => ({ date, mealType })))
    .filter(target => !savedMeals.some(row => row.date === target.date && row.mealType === target.mealType));
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [result, setResult] = useState<OfferResult | null>(null);
  const [checkingOffers, setCheckingOffers] = useState(false);
  const [refreshingOffers, setRefreshingOffers] = useState(false);
  const [refreshError, setRefreshError] = useState('');
  const [refreshDone, setRefreshDone] = useState(false);
  const [offerNotice, setOfferNotice] = useState<'changed' | 'failed' | null>(null);
  const pendingCheck = useRef<AbortController | null>(null);
  useEffect(() => () => { pendingCheck.current?.abort(); pendingCheck.current = null; }, []);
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
      if (response.sourceStatus !== 'LIVE_REFRESHING') setResult(planningResult(key, response));
    }, request.signal, true).then(latest => {
      if (latest?.sourceStatus === 'LIVE_REFRESHING' && !request.signal.aborted) setResult(planningResult(key, latest));
    }).catch(() => {
      if (!request.signal.aborted) setResult({ key, offers: [], failed: true });
    });
    return () => request.abort();
  }, [access, key, recovering, shoppingDate, store]);

  function changeCatalog() {
    pendingCheck.current?.abort(); pendingCheck.current = null;
    setRefreshingOffers(false); setCheckingOffers(false); setRefreshError(''); setRefreshDone(false);
    setResult(null);
    setOfferNotice(null);
    setSelected([]);
    setConfirmed([]);
  }

  async function refreshOffers() {
    if (pendingCheck.current) return;
    const request = new AbortController(); pendingCheck.current = request;
    setRefreshingOffers(true); setRefreshError(''); setRefreshDone(false);
    try {
      if (store === 'LIDL') await refreshStorePrices();
      if (request.signal.aborted) return;
      const latest = await watchOffers([store], shoppingDate, response => {
        const next = planningResult(key, response);
        setResult(previous => response.sourceStatus === 'LIVE_REFRESHING' && !next.offers.length && previous?.key === key
          ? { ...next, offers: previous.offers } : next);
      }, request.signal, true);
      if (latest && !request.signal.aborted) setRefreshDone(!planningResult(key, latest).failed);
    } catch (failure) {
      if (request.signal.aborted) return;
      const limited = failure && typeof failure === 'object' && 'status' in failure && failure.status === 429;
      setRefreshError(limited ? 'Please wait before refreshing store prices again.' : 'Could not refresh promotions. Your selections are kept.');
    } finally {
      if (pendingCheck.current === request) { pendingCheck.current = null; setRefreshingOffers(false); }
    }
  }

  async function create(settings: PlanSettings) {
    await onCreate(settings);
    setUnfinished(pendingStart(scope));
  }

  async function checkSelectedOffers() {
    const request = new AbortController();
    pendingCheck.current = request;
    setCheckingOffers(true);
    setOfferNotice(null);
    try {
      const response = await watchOffers([store], shoppingDate, () => {}, request.signal, true);
      if (!response || pendingCheck.current !== request) return false;
      const current = planningResult(key, response);
      setResult(current);
      if (current.failed) {
        setOfferNotice('failed');
        return false;
      }
      const previous = new Map(offers.map(offer => [offer.id, offer]));
      const latest = new Map(current.offers.map(offer => [offer.id, offer]));
      const retained = selected.filter(id => {
        const before = previous.get(id);
        const after = latest.get(id);
        return before && after && offerTerms(before) === offerTerms(after);
      });
      if (retained.length !== selected.length || !current.offers.length) {
        setSelected(retained);
        setConfirmed(confirmed.filter(id => retained.includes(id)));
        setOfferNotice('changed');
        return false;
      }
      return true;
    } catch {
      if (pendingCheck.current === request) setOfferNotice('failed');
      return false;
    } finally {
      if (pendingCheck.current === request) {
        pendingCheck.current = null;
        setCheckingOffers(false);
      }
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!meals.length || busy || pendingCheck.current || invalidSaved) return;
    const withPromotions = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') !== 'skip' && offers.length > 0;
    if (withPromotions && !await checkSelectedOffers()) return;
    const selectedOffers = withPromotions ? selected : [];
    const body: StartBody = {
      startDate, dayCount, servings, mealTypes: meals, locale: 'pl',
      ...(savedMeals.length ? { savedMeals: savedMeals.map(({ date, mealType, recipeId, servings }) => ({ date, mealType, recipeId, servings })) } : {}),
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
  const productCount = offerGroups(offers).length;
  const verifiedAt = Math.max(0, ...offers.map(offer => Date.parse(offer.details.verifiedAt)).filter(Number.isFinite));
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
  return <form onSubmit={event => void submit(event)} onChange={() => onDraftChange(true)}>
    <SimplePlanSteps step="Promotions" />
    <fieldset disabled={busy || checkingOffers || !preferencesReady} className="min-w-0">
      <section className="mb-4 rounded-2xl border border-primary/15 p-4">
        <h2 className="font-bold">{t('Your saved meals')}</h2>
        <p className="my-2 text-sm text-primary/70">{t('Choose saved recipes first. We will plan the remaining meals.')}</p>
        {savedMeals.map(row => <div key={row.key} className="my-3 space-y-2 border-t border-primary/10 pt-3">
          <p className="font-semibold">{row.name}</p><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <label className="text-sm">{t('Date')}<select className={field} value={row.date} onChange={event => setSavedMeals(current => current.map(item => item.key === row.key ? { ...item, date: event.target.value } : item))}>
              {!dates.includes(row.date) && <option value={row.date}>{row.date}</option>}{dates.map(date => <option key={date}>{date}</option>)}
            </select></label>
            <label className="text-sm">{t('Meal')}<select className={field} value={row.mealType} onChange={event => setSavedMeals(current => current.map(item => item.key === row.key ? { ...item, mealType: event.target.value as MealType } : item))}>
              {(Object.keys(mealTypes) as MealType[]).map(type => <option key={type} value={type}>{t(mealTypes[type])}</option>)}
            </select></label>
            <label className="text-sm">{t('Servings')}<input className={field} type="number" min={1} max={100} required value={row.servings}
              onChange={event => setSavedMeals(current => current.map(item => item.key === row.key ? { ...item, servings: event.target.valueAsNumber } : item))} /></label>
          </div><button type="button" className="min-h-11 text-sm underline" onClick={() => { setSavedMeals(current => current.filter(item => item.key !== row.key)); onDraftChange(true); }}>{t('Remove')} · {row.name}</button>
        </div>)}
        {invalidSaved && <p role="alert" className="text-sm text-red-700">{t('Choose a different valid meal for each saved recipe.')}</p>}
        <button type="button" className="min-h-11 text-sm font-semibold underline" disabled={invalidSaved || !availableMeals.length} onClick={() => setPicker(true)}>{t('Add saved recipes')}</button>
      </section>
      {picker && <SavedRecipePicker initialServings={servings} onClose={() => setPicker(false)} maxSelection={availableMeals.length} onChooseMany={recipes => {
        const additions = recipes.slice(0, availableMeals.length).map((recipe, index) => ({
          ...availableMeals[index], key: crypto.randomUUID(), name: recipe.name, recipeId: recipe.id, servings,
        }));
        if (additions.length) { setSavedMeals(current => [...current, ...additions]); onDraftChange(true); }
        setPicker(false);
      }} />}
      <section className="rounded-2xl border border-primary/10 bg-accent/12 px-4 py-5 sm:rounded-3xl sm:p-7" aria-labelledby="simple-offers-title">
        <div className="mb-4 sm:mb-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="simple-offers-title" className="text-2xl font-bold tracking-tight sm:text-3xl">{t('Current promotions')}</h2>
            {access && <button type="button" className="min-h-11 rounded-lg border border-primary/20 bg-white px-3 py-2 text-sm font-semibold disabled:opacity-50"
              disabled={Boolean(offersLoading) || refreshingOffers} onClick={() => void refreshOffers()}>
              {t(refreshingOffers ? 'Refreshing promotions…' : 'Refresh promotions')}
            </button>}
          </div>
          <p className="mt-1.5 max-w-lg text-sm text-primary/75">{t('Select products you want to use, or let us pick from the available offers.')}</p>
        </div>
        {access && !offersLoading && <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-primary/70" aria-live="polite">
          <span>{t('Available products: {count}', { count: productCount })}</span>
          {verifiedAt > 0 && <span>{t('Prices checked: {time}', { time: new Date(verifiedAt).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) })}</span>}
        </div>}
        {refreshError && <p role="alert" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm">{t(refreshError)}</p>}
        {refreshDone && <p role="status" className="mb-3 text-sm">{t('Promotions checked. Available selections are kept.')}</p>}
        {result?.sourceStatus === 'LIVE_REFRESHING' && !refreshingOffers && <p role="status" className="mb-3 text-sm">{t('Lidl is refreshing in the background. Saved offers are available.')}</p>}
        {result?.summary?.diagnostics && result.summary.diagnostics.needsReview > 0 && <p className="mb-3 text-xs leading-5 text-primary/70">
          {t('Only offers with a confirmed price, quantity and validity are shown. Some leaflet offers still need checking.')}{' '}
          <a className="underline" href={result.summary.sourceUrl} target="_blank" rel="noopener noreferrer">{t('View the full leaflet')}</a>
        </p>}
        {offerNotice && <p role="alert" className="mb-3 text-sm">{t(offerNotice === 'changed'
          ? 'Promotions changed. Review the current list before starting your meal plan.'
          : 'Could not check the current promotions. Try again or plan without promotions.')}</p>}
        {offersFailed && hasOffers && <p role="status" className="mb-3 text-sm">{t('Showing the last verified offers. The latest promotions could not be loaded.')}</p>}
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
          <label>{t('Maximum minutes per meal')}<input className={field} type="number" min={5} max={240} value={maxMinutes} required onChange={event => setMaxMinutes(event.target.valueAsNumber)} /></label>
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
        {hasOffers && <button className={`${button} w-full sm:w-auto`} type="submit" disabled={!meals.length || invalidSaved}>
          {t(checkingOffers ? 'Checking current promotions…' : busy ? 'Starting your meal plan…' : 'Build meal plan')}
        </button>}
        <button className={hasOffers ? 'min-h-11 px-2 text-sm font-semibold underline disabled:opacity-50' : `${button} w-full sm:w-auto`}
          type="submit" value="skip" disabled={!meals.length || invalidSaved}>
          {t(busy && !hasOffers ? 'Starting your meal plan…' : 'Plan without promotions')}
        </button>
      </div>
    </fieldset>
  </form>;
}
