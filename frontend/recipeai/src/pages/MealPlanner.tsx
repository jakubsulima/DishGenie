import type { OfferSelectionDraft } from "../lib/offerSelection";
import WeekCycleWorkspace from "../components/WeekCycleWorkspace";
import { clearIntent } from "../lib/weekCycle";
import { useUser } from "../context/context";
import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, useBlocker, useSearchParams, useLocation } from "react-router-dom";
import { useLanguage } from "../context/languageContext";
import MealPlanForm from "../components/MealPlanForm";
import MealPlanSlotCard from "../components/MealPlanSlotCard";
import PlannerWeek from "../components/PlannerWeek";
import MealPlanningStatus from "../components/MealPlanningStatus";
import PlannerDialog from "../components/PlannerDialog";
import PlannerMenu from "../components/PlannerMenu";
import SimplePlanStart from "../components/SimplePlanStart";
import SimplePlanMeals from "../components/SimplePlanMeals";
import PlanChecklistAction from "../components/PlanChecklistAction";
import { getMealPlanWorkspace, type MealPlanWorkspace } from "../lib/shoppingChecklist";
import { isSimplePlan, startSimplePlan } from "../lib/simpleMealPlan";
import { changePlanSlot, formatPlanDateRange, generatePlanSlot,
  getMealPlan, isSlotGenerating, listMealPlans,
  updatePlanSettings, startWeekGeneration, getWeekGeneration, cancelWeekGeneration, type GenerationProgress,
  type MealPlan, type PlanSummary } from "../lib/mealPlans";
import { captureEvent } from "../lib/posthog";

export default function MealPlanner() {
  const location = useLocation();
  const offerSelection = (location.state as {offerSelection?:OfferSelectionDraft}|null)?.offerSelection;
  const { t, locale } = useLanguage();
  const { user } = useUser();
  const translations = useRef(t); translations.current = t;
  const [params, setParams] = useSearchParams();
  const paramsSetter = useRef(setParams); paramsSetter.current = setParams;
  const selectedId = params.get("plan");
  const [summaries, setSummaries] = useState<PlanSummary[]>([]);
  const [workspace, setWorkspace] = useState<MealPlanWorkspace | null>(null);
  const [plan, setPlan] = useState<MealPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const creatingNew = !selectedId && params.get("new") === "1";
  const startScope = `simple-form:${user?.id ?? "current"}`;
  const view = params.get("view") === "shopping" ? "shopping" : "meals";
  const [editingSettings, setEditingSettings] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsSnapshot, setSettingsSnapshot] = useState<MealPlan | null>(null);
  const drafts = useRef(new Set<string>());
  const [revisionBusy, setRevisionBusy] = useState<Set<string>>(new Set());
  const draftChanged = useCallback((id: string, dirty: boolean) => {
    if (dirty) drafts.current.add(id); else drafts.current.delete(id);
  }, []);
  const settingsDraftChanged = useCallback((dirty: boolean) => draftChanged("settings", dirty), [draftChanged]);
  const revisionBusyChanged = useCallback((id: string, busy: boolean) => {
    setRevisionBusy(previous => {
      if (previous.has(id) === busy) return previous;
      const next = new Set(previous); if (busy) next.add(id); else next.delete(id); return next;
    });
  }, []);
  const operationEpoch = useRef(0);
  const slotRequests = useRef(new Map<string, { version: number; id: string }>());
  const route = useRef(selectedId);
  route.current = selectedId;
  const applySaved = useCallback((saved: MealPlan) => {
    if (route.current !== saved.id) return;
    setPlan(current => current?.id === saved.id && current.version > saved.version ? current : saved);
  }, []);
  const navigatePlan = (next: Record<string, string>) => {
    if (busy || revisionBusy.size) return;
    if (drafts.current.size && !window.confirm(t("Discard unfinished changes?"))) return;
    drafts.current.clear(); setParams(next); setHistoryOpen(false);
  };
  const blocker = useBlocker(({ currentLocation, nextLocation }) => drafts.current.size > 0 && (
    currentLocation.pathname !== nextLocation.pathname || new URLSearchParams(currentLocation.search).get("plan") !== new URLSearchParams(nextLocation.search).get("plan")
    || new URLSearchParams(currentLocation.search).get("new") !== new URLSearchParams(nextLocation.search).get("new")));
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm(t("Discard unfinished changes?"))) { drafts.current.clear(); blocker.proceed(); }
    else blocker.reset();
  }, [blocker, t]);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (drafts.current.size) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  const [job, setJob] = useState<GenerationProgress | null>(null);
  const [jobLoadedFor, setJobLoadedFor] = useState<string | null>(null);
  const jobRequest = useRef({ planId: "", version: -1, id: "" });
  const [error, setError] = useState("");
  const [generationError, setGenerationError] = useState("");
  const working = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let ignore = false;
    setLoading(true); setError(""); setGenerationError(""); setPlan(null); setEditingSettings(false); setSettingsSnapshot(null); setRevisionBusy(new Set());
    const history = listMealPlans();
    Promise.all([selectedId || creatingNew ? history.catch(() => []) : history, selectedId ? getMealPlan(selectedId) : Promise.resolve(null), getMealPlanWorkspace()])
      .then(([list, current, savedWorkspace]) => { if (!ignore) {
        setWorkspace(savedWorkspace);
        setSummaries(list);
        if (creatingNew && savedWorkspace.preparingPlanId) {
          paramsSetter.current({ plan: savedWorkspace.preparingPlanId }, { replace: true }); return;
        }
        if (!selectedId && !creatingNew) {
          const preferred = savedWorkspace.activePlanId ?? savedWorkspace.preparingPlanId;
          if (preferred) { paramsSetter.current({ plan: preferred }, { replace: true }); return; }
        }
        setPlan(previous => previous?.id === current?.id && previous && current && previous.version > current.version ? previous : current);
        captureEvent("planner_opened", { entryPoint: "navigation", isReturningUser: list.length > 0 });
      } })
      .catch(() => { if (!ignore) setError(translations.current("Could not load meal plans. Please refresh and try again.")); })
      .finally(() => { if (!ignore) setLoading(false); });
    return () => { ignore = true; };
  }, [selectedId, creatingNew]);

  const run = async (operation: () => Promise<MealPlan>, scope: "plan" | "generation" = "plan") => {
    if (working.current || revisionBusy.size) return;
    const operationRoute = selectedId;
    operationEpoch.current++;
    working.current = true; setBusy(true); setError(""); setGenerationError("");
    try {
      const updated = await operation();
      if (!mounted.current || route.current !== operationRoute) return;
      setPlan(current => current?.id === updated.id && current.version > updated.version ? current : updated);
      if (selectedId !== updated.id) {
        setParams({ plan: updated.id }, { replace: true });
        return updated;
      }
      if (isSimplePlan(updated)) {
        setSummaries(list => list.map(item => item.id === updated.id ? {
          ...item, version: updated.version, status: updated.plan.status,
          plannedSlots: updated.plan.slots.filter(slot => slot.recipe && !slot.skipped).length,
        } : item));
        return updated;
      }
      try { const list = await listMealPlans(); if (mounted.current && route.current === operationRoute) setSummaries(list); }
      catch { /* The mutation succeeded; history can be refreshed independently. */ }
      return updated;
    } catch (failure) {
      if (!mounted.current || route.current !== operationRoute) return;
      const status = failure && typeof failure === "object" && "status" in failure ? failure.status
        : failure && typeof failure === "object" && "response" in failure ? (failure.response as { status?: number })?.status : null;
      const report = scope === "generation" ? setGenerationError : setError;
      const message = failure instanceof Error ? failure.message : "";
      const showMessage = ["Update preparation instructions after changing ingredients.", "Use preparation time in minutes.", "Check recipe fields."].includes(message);
      report(message.startsWith('Recipe consistency: ') ? t('Recipe needs a correction: {problem}', { problem: message.slice('Recipe consistency: '.length) })
        : showMessage ? t(message)
        : status === 409 ? t("The plan changed or a meal is still generating. The latest saved version has been loaded.")
        : !selectedId && status === 403 ? t("Promotions became unavailable. Try planning without promotions.")
        : status === 422 ? t(plan && isSimplePlan(plan)
          ? "Could not update this meal. Check the recipe or try again."
          : "Current offers could not provide enough priced ingredients. Change the stores, shopping date or selected offers. Saved meals are kept.")
        : status === 429 ? t("Generation limit reached. Your saved meals are safe. Try again later.")
        : t("This action could not finish. Your saved meals are safe. Refresh the plan before retrying."));
      if (selectedId) {
        try { const current = await getMealPlan(selectedId); if (mounted.current && route.current === operationRoute) applySaved(current); }
        catch { /* Keep the last confirmed snapshot and visible error. */ }
      }
    } finally {
      working.current = false; operationEpoch.current++;
      if (mounted.current) setBusy(false);
    }
  };

  useEffect(() => {
    setJob(null);
    setJobLoadedFor(null);
    if (!selectedId) return;
    let ignore = false;
    let polling = false;
    const poll = async () => {
      if (polling || working.current) return;
      polling = true;
      const epoch = operationEpoch.current;
      try {
        const [current, saved] = await Promise.all([getWeekGeneration(selectedId), getMealPlan(selectedId)]);
        if (ignore || epoch !== operationEpoch.current || working.current) return;
        setJob(current);
        setPlan(previous => previous?.id === saved.id && previous.version >= saved.version ? previous : saved);
        setJobLoadedFor(selectedId);
      } catch { /* The last confirmed plan remains usable during a temporary polling failure. */ }
      finally { polling = false; }
    };
    void poll(); const timer = window.setInterval(() => void poll(), 2500);
    return () => { ignore = true; window.clearInterval(timer); };
  }, [selectedId]);
  useEffect(()=>{
    if(!plan || plan.plan.schemaVersion<4 || job?.status!=="COMPLETED")return;
    const key=`recipeai-week-ready:${job.id}`;
    if(sessionStorage.getItem(key))return;
    captureEvent("week_cycle_ready",{slotCount:job.total,completedCount:job.completed,durationMs:Math.max(0,Date.now()-Date.parse(plan.createdAt))});
    sessionStorage.setItem(key,"1");
  },[job,plan]);
  useEffect(() => {
    if (job?.status !== 'COMPLETED') return;
    let active = true;
    void getMealPlanWorkspace().then(saved => { if (active) setWorkspace(saved); }).catch(() => undefined);
    return () => { active = false; };
  }, [job?.status, selectedId]);
  const generateMissing = () => {
    if (!plan || working.current) return;
    const previousFinished = job?.id === jobRequest.current.id && job.status !== "QUEUED" && job.status !== "RUNNING";
    if (jobRequest.current.planId !== plan.id || jobRequest.current.version !== plan.version || previousFinished)
      jobRequest.current = { planId: plan.id, version: plan.version, id: crypto.randomUUID() };
    void run(async () => {
      const started = await startWeekGeneration(plan, jobRequest.current.id); if (mounted.current && route.current === plan.id) setJob(started);
      captureEvent("meal_plan_generation_requested", { planId: plan.id, generationId: started.id, dayCount: plan.plan.settings.dayCount, slotCount: started.total, servings: plan.plan.settings.servings });
      return getMealPlan(plan.id);
    }, "generation");
  };
  const cancelGeneration = () => {
    if (!plan || !job) return;
    void run(async () => {
      const cancelled = await cancelWeekGeneration(plan, job.id);
      if (mounted.current && route.current === plan.id) setJob(cancelled);
      return getMealPlan(plan.id);
    }, "generation");
  };
  const generateSlot = (slotId: string) => {
    if (!plan) return;
    let request = slotRequests.current.get(slotId);
    if (!request || request.version !== plan.version) {
      request = { version: plan.version, id: crypto.randomUUID() }; slotRequests.current.set(slotId, request);
    }
    const requestId = request.id;
    void run(() => generatePlanSlot(plan, slotId, requestId), "generation");
  };
  const jobRunning = job?.status === "QUEUED" || job?.status === "RUNNING";
  const remoteBusy = jobRunning || (plan?.plan.slots.some(isSlotGenerating) ?? false);
  const disabled = busy || remoteBusy || revisionBusy.size > 0;
  const planned = plan?.plan.slots.filter(slot => slot.recipe && !slot.skipped).length ?? 0;
  const remaining = plan?.plan.slots.filter(slot => !slot.recipe && !slot.skipped).length ?? 0;
  const total = planned + remaining;
  const dates = [...new Set(plan?.plan.slots.map(slot => slot.date) ?? [])];
  const range = plan ? [dates[0] ?? plan.plan.settings.startDate, dates.at(-1) ?? plan.plan.settings.startDate].filter((date, index, all) => index === 0 || date !== all[0]).map(date => new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }).format(new Date(`${date}T12:00:00`))).join(" – ") : t("Saved meal plans");
  const simple = plan && isSimplePlan(plan);
  const focusSlotId = location.hash.startsWith("#meal-slot-") ? location.hash.slice("#meal-slot-".length) : undefined;
  const button = "min-h-11 rounded-lg border border-primary/20 px-4 py-2 text-sm font-semibold hover:bg-primary/5 disabled:opacity-40";
  const menuButton = "block min-h-11 w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-primary/5 disabled:opacity-40";

  if (view === "shopping") {
    const destination = new URLSearchParams(params);
    destination.delete("view");
    return <Navigate replace to={`/ShoppingList?${destination}`} />;
  }

  return <div className="planner mx-auto max-w-4xl px-4 pb-10 pt-5 text-primary sm:pt-8">
    <header className="mb-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="shrink-0 text-2xl font-bold tracking-tight sm:text-3xl">{t("Meal planner")}</h1>
        {simple || !selectedId ? <PlannerMenu modal label={t('Plan options')} disabled={busy}>
          {summaries.length > 0 && <button type="button" className={menuButton} onClick={() => setHistoryOpen(true)}>{t('Saved meal plans')}</button>}
          {workspace?.preparingPlanId && workspace.preparingPlanId !== selectedId
            ? <button type="button" className={menuButton} onClick={() => navigatePlan({ plan: workspace.preparingPlanId! })}>{t('Continue preparing meal plan')}</button>
            : !workspace?.preparingPlanId && simple && <button type="button" className={menuButton} onClick={() => navigatePlan({ new: '1' })}>{t('New plan')}</button>}
          {workspace?.activePlanId && workspace.activePlanId !== selectedId && <button type="button" className={menuButton}
            onClick={() => navigatePlan({ plan: workspace.activePlanId! })}>{t('Active meal plan')}</button>}
        </PlannerMenu> : <div className="flex items-center gap-2">
          {(plan || summaries.length > 0) && <button type="button" disabled={busy || revisionBusy.size > 0} onClick={() => setHistoryOpen(true)} className="min-h-11 whitespace-nowrap rounded-lg px-2 text-sm font-semibold">{range} ▾</button>}
          <PlannerMenu label={t("Plan options")} disabled={busy || revisionBusy.size > 0}>
            <button type="button" className={menuButton} onClick={() => navigatePlan({ new: "1" })}>{t("New plan")}</button>
            {summaries.length > 0 && <button type="button" className={menuButton} onClick={() => setHistoryOpen(true)}>{t("Saved meal plans")}</button>}
            {plan && <>
              <button type="button" className={menuButton} disabled={disabled} onClick={() => { setSettingsSnapshot(current => current ?? plan); setError(""); setEditingSettings(true); }}>{t("Planner settings")}</button>
              <button type="button" className={menuButton} disabled={busy} onClick={() => void run(() => getMealPlan(plan.id))}>{t("Refresh")}</button>
            </>}
          </PlannerMenu>
        </div>}
      </div>
      {plan && <p className="mt-1 text-sm text-primary/70">{simple && <>{formatPlanDateRange(plan, locale)} · </>}{t("{count} people", { count: plan.plan.settings.servings })} · {t("{planned} of {total} meals", { planned, total })}</p>}
    </header>
    <PlannerDialog open={historyOpen} title={t("Saved meal plans")} onClose={() => setHistoryOpen(false)}>
      <ul className="divide-y divide-primary/10">{summaries.map(item => <li key={item.id}>
        <button type="button" className="min-h-14 w-full py-3 text-left" aria-current={item.id === selectedId ? "true" : undefined} onClick={() => navigatePlan({ plan: item.id })}>
          {item.startDate} · {item.plannedSlots}/{item.totalSlots}
          {!simple && selectedId && <> · {t(item.status === "ACCEPTED" ? "Accepted" : "Draft")}</>}
        </button>
      </li>)}</ul>
      <button type="button" className={`${button} mt-4`} onClick={() => navigatePlan(workspace?.preparingPlanId ? { plan: workspace.preparingPlanId } : { new: "1" })}>{t(workspace?.preparingPlanId ? 'Continue preparing meal plan' : 'New plan')}</button>
    </PlannerDialog>
    {error && !editingSettings && <div role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}
      <button disabled={busy} className="ml-3 min-h-11 underline" onClick={() => selectedId ? void run(() => getMealPlan(selectedId)) : window.location.reload()}>{t("Refresh")}</button></div>}
    {loading ? <p role="status">{t("Loading meal plans...")}</p> : !selectedId ? <SimplePlanStart scope={startScope} userId={user?.id}
      offerSelection={offerSelection} onDraftChange={settingsDraftChanged} startHint={params.get("start") ?? undefined} busy={busy} onCreate={settings => run(async () => {
      try {
        const saved = await startSimplePlan(settings);
        clearIntent(startScope);
        settingsDraftChanged(false);
        captureEvent("week_cycle_started", {dayCount: settings.dayCount, slotCount: saved.plan.slots.length});
        return saved;
      } catch(error) {
        const status=error&&typeof error==="object"&&"status"in error?error.status:null;
        if([400,403,404,409,422,429].includes(Number(status))) clearIntent(startScope);
        if(status === 403) window.dispatchEvent(new Event('offers-access-changed'));
        throw error;
      }
    })} /> : simple && plan ? <SimplePlanMeals key={plan.id} plan={plan} focusSlotId={focusSlotId} job={job}
      archived={Boolean(workspace && plan.id !== workspace.activePlanId && plan.id !== workspace.preparingPlanId)}
      waitingForJob={jobLoadedFor !== plan.id} generationError={generationError} error={error}
      disabled={disabled || jobLoadedFor !== plan.id} busy={busy}
      onResume={generateMissing} onStop={cancelGeneration} onDraftChange={draftChanged} run={run} /> : plan ? <>
      {plan.plan.schemaVersion >= 4 ? <WeekCycleWorkspace archived={Boolean(workspace && plan.id !== workspace.activePlanId && plan.id !== workspace.preparingPlanId)} key={plan.id} plan={plan} onSaved={applySaved} onGenerate={generateSlot}
        onDraftChange={draftChanged} onBusyChange={setBusy} onResume={generateMissing} onStop={cancelGeneration} job={job} generationError={generationError} busy={busy}
        onNextWeek={() => { const start = new Date(`${plan.plan.settings.startDate}T12:00:00`); start.setDate(start.getDate() + plan.plan.settings.dayCount);
          const date = `${start.getFullYear()}-${String(start.getMonth()+1).padStart(2,"0")}-${String(start.getDate()).padStart(2,"0")}`; navigatePlan({new:"1",start:date}); }} /> : <>
      <MealPlanningStatus job={job} failure={generationError} planned={planned} remaining={remaining} singleMealRunning={Boolean(plan.plan.slots.some(isSlotGenerating))} busy={busy||revisionBusy.size>0} allowResume onResume={generateMissing} onStop={cancelGeneration}/>
      <div>
        <PlannerWeek key={plan.id} planId={plan.id} slots={plan.plan.slots} visible focusSlotId={location.hash.startsWith('#meal-slot-')?location.hash.slice('#meal-slot-'.length):undefined} renderSlot={slot => <MealPlanSlotCard archived={Boolean(workspace && plan.id !== workspace.activePlanId && plan.id !== workspace.preparingPlanId)} key={slot.id} slot={slot} busy={disabled} plan={plan} onApplied={applySaved} onDraftChange={draftChanged} onBusyChange={revisionBusyChanged}
          onGenerate={() => generateSlot(slot.id)} onChange={(action, servings) => void run(() => changePlanSlot(plan, slot.id, action, servings))} />} />
        {planned > 0 && <PlanChecklistAction plan={plan} disabled={disabled} archived={Boolean(workspace?.activePlanId && workspace.activePlanId !== plan.id)} />}
      </div>
      </>}
      <PlannerDialog open={editingSettings} title={t("Planner settings")} onClose={() => setEditingSettings(false)}>
        {error && <p role="alert" className="mb-3 text-sm text-red-700">{error}</p>}
        {settingsSnapshot && settingsSnapshot.version !== plan.version && <div className="mb-4 space-y-2 text-sm">
          <p role="alert">{t("The plan changed. Your settings draft is kept. Reload saved settings before retrying.")}</p>
          <button type="button" className={button} onClick={() => {
            if (!drafts.current.has("settings") || window.confirm(t("Discard unfinished changes?"))) { settingsDraftChanged(false); setSettingsSnapshot(plan); }
          }}>{t("Reload saved settings")}</button>
        </div>}
        {settingsSnapshot && <MealPlanForm key={`${settingsSnapshot.id}:${settingsSnapshot.version}`} onDraftChange={settingsDraftChanged} initialSettings={settingsSnapshot.plan.settings} busy={disabled} onCreate={settings => void run(async () => {
          const updated = await updatePlanSettings(settingsSnapshot, settings); setEditingSettings(false); setSettingsSnapshot(null); settingsDraftChanged(false); return updated;
        })} />}
      </PlannerDialog>
    </> : null}
  </div>;
}
