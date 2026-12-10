import type { OfferSelectionDraft } from "../lib/offerSelection";
import { Link } from "react-router-dom";
import PlannerDisclosure from "./PlannerDisclosure";
import { useEffect, useState, type FormEvent } from "react";
import { useFridge } from "../context/fridgeContext";
import { useUser } from "../context/context";
import { useOffersAccess } from "../context/offersAccessContext";
import type { WeekException } from "../lib/weekCycle";
import { durableIntent, readyPortions, type ReadyPortions } from "../lib/weekCycle";
import DealSelection from "./DealSelection";
import { useLanguage } from "../context/languageContext";
import { getShoppingPreferences, localDateInput, type PlanSettings, type MealType, type PlanStore } from "../lib/mealPlans";

export default function MealPlanForm({ busy, onCreate, initialSettings, onDraftChange, startDateHint, offerSelection }: {
  offerSelection?: OfferSelectionDraft; startDateHint?: string; initialSettings?: PlanSettings; onDraftChange?: (dirty: boolean) => void; busy: boolean; onCreate: (settings: PlanSettings) => void;
}) {
  const { t, locale } = useLanguage();
  const { user } = useUser();
  const offersAvailable = useOffersAccess();
  const { fridgeItems } = useFridge();
  const [exceptionDate, setExceptionDate] = useState<string | null>(null);
  const [weekExceptions, setWeekExceptions] = useState<WeekException[]>([]);
  const [priorityFridgeIds, setPriorityFridgeIds] = useState<number[]>([]);
  const [planningMode, setPlanningMode] = useState<"PRACTICAL" | "PROMOTIONS_FIRST">("PRACTICAL");
  const [ready,setReady] = useState<ReadyPortions[]>([]);
  useEffect(()=>{ let ignore=false; void readyPortions().then(value=>{if(!ignore)setReady(value);}).catch(()=>{});return()=>{ignore=true;}; },[]);
  const [startDate, setStartDate] = useState(() => startDateHint ?? localDateInput());
  const [dayCount, setDayCount] = useState(7);
  const [servings, setServings] = useState(2);
  const [budget, setBudget] = useState("");
  const [maxMinutes, setMaxMinutes] = useState(45);
  const [meals, setMeals] = useState<MealType[]>(["LUNCH", "DINNER"]);
  const [stores, setStores] = useState<PlanStore[]>(["LIDL"]);
  const [shoppingDate, setShoppingDate] = useState(() => localDateInput());
  const [maxStores, setMaxStores] = useState(1);
  const [loyaltyStores, setLoyaltyStores] = useState<PlanStore[]>([]);
  const [confirmedCouponOffers, setConfirmedCouponOffers] = useState<string[]>([]);
  const [selectedOffers, setSelectedOffers] = useState<string[]>([]);
  const [allowRepeats, setAllowRepeats] = useState(false);
  const [preferencesLoading, setPreferencesLoading] = useState(true);
  useEffect(() => {
    let ignore = false;
    const chosen = offerSelection && offerSelection.userId === user?.id && offerSelection.selectedOffers.length>0 ? offerSelection : null;
    const load = async () => {
      if (initialSettings) return { saved: initialSettings, restore: true };
      try {
        const pending = localStorage.getItem(`recipeai-cycle-intent:form:${user?.id ?? "current"}`);
        if (pending) {
          const saved = JSON.parse(pending).body as PlanSettings | undefined;
          if (saved?.startDate && saved.mealTypes && saved.stores) return { saved, restore: true };
        }
      } catch { /* An unreadable local intent must not prevent practical planning. */ }
      return { saved: await getShoppingPreferences().catch(()=>null), restore: false };
    };
    void load().then(({ saved, restore }) => {
      if (ignore) return;
      if (!restore && chosen) {
        setPlanningMode("PROMOTIONS_FIRST"); setStores(chosen.stores); setShoppingDate(chosen.shoppingDate);
        setStartDate(startDateHint ?? (chosen.shoppingDate>localDateInput()?chosen.shoppingDate:localDateInput()));
        setSelectedOffers(chosen.selectedOffers); setConfirmedCouponOffers(chosen.confirmedCouponOffers); setLoyaltyStores(chosen.loyaltyStores);
      }
      if (!saved) return;
      if (restore || !chosen) setPlanningMode((restore || saved.cyclePreferences) && saved.planningMode === "PROMOTIONS_FIRST" ? "PROMOTIONS_FIRST" : "PRACTICAL");
      if (restore) {
        setStartDate(saved.startDate); setWeekExceptions(saved.weekExceptions ?? []); setPriorityFridgeIds(saved.priorityFridgeIds ?? []);
        setShoppingDate(saved.shopping?.shoppingDate ?? (saved.startDate < localDateInput() ? "" : localDateInput()));
        setSelectedOffers(saved.shopping?.selectedOffers ?? []); setConfirmedCouponOffers(saved.shopping?.confirmedCouponOffers ?? []);
      }
      setDayCount(saved.dayCount); setServings(saved.servings); setBudget(saved.budget == null ? "" : String(saved.budget));
      setMaxMinutes(saved.maxMinutes); setMeals(saved.mealTypes); if (restore || !chosen) setStores(saved.stores);
      setMaxStores(saved.shopping?.maxStores ?? 1); if (restore || !chosen) setLoyaltyStores(saved.shopping?.loyaltyStores ?? []); setAllowRepeats(saved.shopping?.allowRepeats ?? false);
    }).catch(() => { /* Defaults remain usable when preferences cannot be loaded. */ }).finally(() => { if (!ignore) setPreferencesLoading(false); });
    return () => { ignore = true; };
  }, [initialSettings, user?.id, offerSelection, startDateHint]);
  const clearOffers = () => { setSelectedOffers([]); setConfirmedCouponOffers([]); };
  const today = localDateInput();
  const nextWeek = localDateInput(7);
  const effectiveMode = offersAvailable ? planningMode : "PRACTICAL";
  const latestShoppingDate = effectiveMode === "PRACTICAL" ? startDate : startDate < nextWeek ? startDate : nextWeek;
  const historicalShopping = Boolean(initialSettings && (initialSettings.startDate < today
    || initialSettings.shopping?.shoppingDate && initialSettings.shopping.shoppingDate < today));
  const inputClass = "mt-1 w-full rounded-lg border border-primary/20 bg-white p-3 text-primary";
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!stores.length || !meals.length) return;
    const fields = { startDate, dayCount, servings, budget: budget === "" ? null : Number(budget), maxMinutes, mealTypes: meals, stores, locale: initialSettings?.locale ?? "pl" as const,
      planningMode: effectiveMode, budgetMode: budget === "" ? "NONE" as const : "SOFT" as const,
      weekExceptions: weekExceptions.filter(e => e.date >= startDate && e.date < localDateAfter(startDate, dayCount) && meals.includes(e.mealType)), priorityFridgeIds,
      shopping: { shoppingDate: shoppingDate || null, maxStores, loyaltyStores, confirmedCouponOffers: offersAvailable ? confirmedCouponOffers : [], selectedOffers: offersAvailable ? selectedOffers : [], allowRepeats } };
    const intent = initialSettings ? { body: fields, requestId: initialSettings.requestId } : durableIntent(`form:${user?.id ?? "current"}`, fields);
    onCreate({ ...intent.body, requestId: intent.requestId });
  };
  return <form onChange={() => onDraftChange?.(true)} onSubmit={submit} onInvalidCapture={event => {
    // Reveal only the section containing the invalid field before the browser focuses it.
    if (!(event.target instanceof HTMLElement)) return;
    let parent = event.target.parentElement;
    while (parent && parent !== event.currentTarget) {
      if (parent instanceof HTMLDetailsElement) parent.open = true;
      parent = parent.parentElement;
    }
  }} className="planner-create rounded-xl bg-white py-2 sm:p-6">
    <fieldset disabled={busy || preferencesLoading} className="min-w-0 space-y-5 disabled:opacity-60">
      <legend className="mb-2 text-xl font-semibold">{t(initialSettings ? "Planner settings" : "New plan")}</legend>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <label className="col-span-2 sm:col-span-1">{t("Start date")}<input type="date" disabled={Boolean(initialSettings)} required min={today} value={startDate} onChange={e => setStartDate(e.target.value)} className={inputClass} /></label>
        <label>{t("Number of days")}<input type="number" disabled={Boolean(initialSettings)} required min={1} max={7} value={dayCount} onChange={e => setDayCount(Number(e.target.value))} className={inputClass} /></label>
        <label>{t("People")}<input type="number" disabled={Boolean(initialSettings)} required min={1} max={100} value={servings} onChange={e => setServings(Number(e.target.value))} className={inputClass} /></label>
      </div>
      <fieldset><legend className="mb-2 font-semibold">{t("Meals to plan")}</legend>
        <div className="flex flex-wrap gap-2">{(["BREAKFAST", "LUNCH", "DINNER"] as const).map(meal => <label key={meal} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${meals.includes(meal) ? "border-primary/25 bg-primary/5 font-semibold" : "border-primary/10"}`}>
          <input type="checkbox" disabled={Boolean(initialSettings)} checked={meals.includes(meal)} onChange={e => setMeals(current => e.target.checked ? [...current, meal] : current.filter(m => m !== meal))} />
          {t(meal === "BREAKFAST" ? "Breakfast" : meal === "LUNCH" ? "Lunch" : "Dinner")}
        </label>)}</div>
      </fieldset>
      <label className="block">{t("Maximum minutes per meal")}<input type="number" required min={5} max={240} value={maxMinutes} onChange={e => setMaxMinutes(Number(e.target.value))} className={inputClass} /></label>
      {!meals.length && <p role="alert" className="text-sm text-red-700">{t("Choose at least one meal to plan.")}</p>}
      {!stores.length && <p role="alert" className="text-sm text-red-700">{t("Choose at least one store in Shopping settings.")}</p>}

      <details className="border-y border-primary/10 py-3">
        <summary className="min-h-11 cursor-pointer py-2 font-semibold">{t("Customize")}</summary>
      <p className="text-sm text-primary/75">{stores.map(store => store === "LIDL" ? "Lidl" : "Biedronka").join(" · ") || t("Preferred stores")} · {t("Shopping date")}: {shoppingDate ? new Date(`${shoppingDate}T12:00:00`).toLocaleDateString(locale, { day: "numeric", month: "short" }) : t("Choose a date")}</p>
      {offersAvailable && <section aria-label={t("Promotions")} className="space-y-3">
        <label className="block" htmlFor="plan-planning-mode">{t("Planning style")}</label><select id="plan-planning-mode" className={inputClass} value={effectiveMode} onChange={e => { setPlanningMode(e.target.value as "PRACTICAL"|"PROMOTIONS_FIRST"); clearOffers(); }}><option value="PRACTICAL">{t("Practical week")}</option><option value="PROMOTIONS_FIRST">{t("Plan from promotions")}</option></select>
      {effectiveMode === "PROMOTIONS_FIRST" && <DealSelection stores={stores} shoppingDate={shoppingDate} loyaltyStores={loyaltyStores} selected={selectedOffers} confirmed={confirmedCouponOffers} onSelected={setSelectedOffers} onConfirmed={setConfirmedCouponOffers} onLoyaltyChange={setLoyaltyStores} />}
      </section>}
        <div className="divide-y divide-primary/10 pt-2 [&>details>summary]:min-h-12 [&>details>summary]:cursor-pointer [&>details>summary]:py-3 [&>details>summary]:text-sm [&>details>summary]:font-semibold">
      <details><summary>{t("Cooking")}</summary>
      <section aria-label={t("Cooking")} className="space-y-3 pb-5 pt-2">
        <label className="flex items-center gap-2"><input type="checkbox" checked={allowRepeats} onChange={e => setAllowRepeats(e.target.checked)} />{t("Allow repeated meals")}</label>
      </section></details>
      {!initialSettings && <>
      <details><summary>{t("Exceptions this week")}</summary>
      <section aria-label={t("This week")} className="space-y-3 pb-5 pt-2">
          <p className="mb-2 text-sm text-primary/65">{t("Choose a day to adjust its meals.")}</p>
          <div className="flex flex-wrap gap-2">{Array.from({length:dayCount},(_,n)=>localDateAfter(startDate,n)).map(date=><button type="button" key={date} aria-pressed={exceptionDate===date} onClick={()=>setExceptionDate(current=>current===date?null:date)} className={`min-h-11 rounded-lg border px-3 py-2 text-sm ${exceptionDate===date?'bg-primary text-white':'border-primary/20'}`}>
            {new Date(`${date}T12:00:00`).toLocaleDateString(locale,{weekday:'short',day:'numeric'})}{weekExceptions.some(e=>e.date===date&&(e.skipped||e.cookForNext||e.maxMinutes))?' •':''}
          </button>)}</div>
          {Array.from({length: dayCount}, (_, n) => localDateAfter(startDate, n)).filter(date=>date===exceptionDate).flatMap(date => meals.map(mealType => {
            const current = weekExceptions.find(e => e.date === date && e.mealType === mealType);
            const update = (patch: Partial<WeekException>) => setWeekExceptions(all => [...all.filter(e => e.date !== date || e.mealType !== mealType), {date, mealType, skipped: false, maxMinutes: null, ...current, ...patch}]);
            return <div className="my-3 grid gap-2 sm:grid-cols-2" key={`${date}:${mealType}`}>
              <label className="flex items-center gap-2"><input type="checkbox" checked={current?.skipped ?? false} onChange={e => update({skipped:e.target.checked})}/>{date} · {t(mealType === "BREAKFAST" ? "Breakfast" : mealType === "LUNCH" ? "Lunch" : "Dinner")} · {t("Away from home")}</label>
              <label className="flex min-h-11 items-center gap-2"><input type="checkbox" disabled={current?.skipped} checked={current?.cookForNext ?? false} onChange={e=>update({cookForNext:e.target.checked})}/>{t("Cook for the next meal too")}</label>
              <label>{t("Time limit for this meal")}<input className={inputClass} type="number" min={5} max={240} value={current?.maxMinutes ?? ""} onChange={e => update({maxMinutes:e.target.value ? Number(e.target.value) : null})}/></label>
            </div>;
          }))}
      </section></details>
      <details><summary>{t("Fridge supplies")}</summary>
      <section aria-label={t("Fridge supplies")} className="space-y-3 pb-5 pt-2">
        {ready.length>0 && <div><h4 className="font-semibold">{t("Remaining prepared portions")}</h4>{ready.map(b=><p className="break-words py-2" key={`${b.planId}:${b.batchId}`}>{b.name} · {b.remaining} {t("servings")} · {t("Check storage before eating")}</p>)}</div>}
        <h4 className="font-semibold">{t("Use this week (optional)")}</h4>
          <p className="text-sm">{t("Unknown quantities need checking. You can skip this review.")}</p>
          {[...fridgeItems].sort((a,b)=>expiryOrder(a.expirationDate).localeCompare(expiryOrder(b.expirationDate))).map(item => <div key={item.id} className="my-3 flex flex-wrap items-center gap-2">
            <label className="flex min-w-0 items-center gap-2"><input type="checkbox" checked={priorityFridgeIds.includes(item.id)} onChange={e => setPriorityFridgeIds(ids => e.target.checked ? [...ids,item.id] : ids.filter(id=>id!==item.id))}/><span className="break-words">{item.name} · {item.quantityAccuracy === "UNKNOWN" || item.amount == null || item.amount === "" ? t("Check at home") : item.amount} {item.unit} {item.expirationDate}{item.quantityAccuracy === "ESTIMATED" ? ` · ${t("Estimated quantity")}` : ""}</span></label>
          </div>)}
          {!fridgeItems.length && <p>{t("Your fridge is empty.")}</p>}
        <Link to="/Fridge" className="inline-flex min-h-11 items-center font-semibold underline">{t("Edit fridge supplies")}</Link>
      </section></details>
      </>}
      <details><summary>{t("Shopping")}</summary>
      <section aria-label={t("Shopping")} className="space-y-3 pb-5 pt-2">
        <label className="block">{t("Store")}<select className={inputClass} value={stores[0] ?? ""} onChange={e => { setStores([e.target.value as PlanStore]); clearOffers(); }}>
          {!stores.length && <option value="">{t("Choose a store")}</option>}
          <option value="LIDL">Lidl</option><option value="BIEDRONKA">Biedronka</option>
        </select></label>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><label htmlFor="plan-budget">{t("Budget for this plan (PLN)")}</label>
          <input id="plan-budget" aria-describedby="plan-budget-help" type="number" min="0.01" max="100000" step="0.01" value={budget} onChange={e => setBudget(e.target.value)} className={inputClass} />
          <p id="plan-budget-help" className="mt-2 text-sm text-primary/70">{t("For the selected meals and days, not all household groceries.")}</p>
        </div>

        <div><label>{t("Shopping date")}<input type="date" disabled={historicalShopping} required min={today} max={latestShoppingDate} value={shoppingDate} onChange={e => { setShoppingDate(e.target.value); clearOffers(); }} className={inputClass} /></label></div>
      </div>
      <PlannerDisclosure title={t("Compare stores and split shopping")}>
        <fieldset><legend className="mb-2 font-semibold">{t("Preferred stores")}</legend>
          <div className="flex flex-wrap gap-6">{(["LIDL", "BIEDRONKA"] as const).map(store => <label key={store} className="flex items-center gap-2">
            <input type="checkbox" checked={stores.includes(store)} onChange={e => { setStores(current => e.target.checked ? [...current, store] : current.filter(s => s !== store)); clearOffers(); }} />
            {store === "LIDL" ? "Lidl" : "Biedronka"}
          </label>)}</div>
        </fieldset>
        <label className="flex items-center gap-2"><input type="checkbox" checked={maxStores === 2} onChange={e => setMaxStores(e.target.checked ? 2 : 1)} />{t("Allow shopping in two stores")}</label>
        <p className="mt-2 text-sm">{t("Two selected chains compare single-store options. Splitting shopping requires your separate choice.")}</p>
      </PlannerDisclosure>
      {effectiveMode !== "PROMOTIONS_FIRST" && <fieldset><legend className="mb-2 font-semibold">{t("My loyalty cards")}</legend>
        {stores.map(store => <label className="mr-5 inline-flex items-center gap-2" key={store}><input type="checkbox" checked={loyaltyStores.includes(store)} onChange={e => { setLoyaltyStores(e.target.checked ? [...loyaltyStores, store] : loyaltyStores.filter(s => s !== store)); if (!e.target.checked) clearOffers(); }} />{store === "LIDL" ? "Lidl Plus" : "Moja Biedronka"}</label>)}
        <p className="mt-2 text-sm">{t("Activate required coupons in the store app.")}</p>
      </fieldset>}
      <p className="text-sm text-primary/65">{t("Budget is optional and never blocks your plan. We remember these settings on your account.")}</p>
      </section></details>
        </div>
      </details>
      <div className="space-y-3 border-t border-primary/10 pt-5">
        <p className="text-center text-sm text-primary/60">{t("{count} days", { count: dayCount })} · {t("{count} people", { count: servings })} · {t("{count} meals", { count: dayCount * meals.length - weekExceptions.filter(e => e.skipped && meals.includes(e.mealType) && e.date >= startDate && e.date < localDateAfter(startDate, dayCount)).length })}</p>
      <button disabled={!meals.length || !stores.length} className="min-h-12 w-full rounded-xl bg-primary px-6 py-3 font-semibold text-white disabled:opacity-50">{busy ? t("Saving...") : t(initialSettings ? "Save planner settings" : "Plan the week")}</button>
      </div>
    </fieldset>
  </form>;
}

function localDateAfter(date: string, days: number) { const day = new Date(`${date}T12:00:00`); day.setDate(day.getDate()+days); return `${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,"0")}-${String(day.getDate()).padStart(2,"0")}`; }

function expiryOrder(date: string | null) { return date ? (/^\d{4}-/.test(date) ? date : date.split("-").reverse().join("-")) : "9999"; }
