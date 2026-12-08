import { useEffect, useRef, useState } from 'react';
import { checkPlanShopping, getMealPlan, getWeekGeneration, isSlotGenerating, type MealPlan, type PlanShopping } from '../lib/mealPlans';
import { shoppingPreview } from '../lib/weekCycle';

type Snapshot = { plan: MealPlan; shopping: PlanShopping };
type Check = { key: string; checked: boolean };

async function loadChecklist(id: string): Promise<Snapshot | null> {
  const [job, plan] = await Promise.all([getWeekGeneration(id), getMealPlan(id)]);
  if (job?.status === 'QUEUED' || job?.status === 'RUNNING' || plan.plan.slots.some(isSlotGenerating)) return null;
  return { plan, shopping: await shoppingPreview(id) };
}

export default function useSimplePlanChecklist(id: string) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [pricingPlan, setPricingPlan] = useState<MealPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [planning, setPlanning] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [checkError, setCheckError] = useState(false);
  const [reload, setReload] = useState(0);
  const [pending, setPending] = useState<Check[]>([]);
  const confirmed = useRef<Snapshot | null>(null);
  const writes = useRef(Promise.resolve());
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    async function load() {
      try {
        const current = await loadChecklist(id);
        if (!active) return;
        confirmed.current = current;
        setSnapshot(current);
        setPricingPlan(current?.plan ?? null);
        setPlanning(!current);
        if (current) setLoading(false);
        else timer = window.setTimeout(() => void load(), 2500);
      } catch {
        if (active) {
          setLoadError(true);
          setLoading(false);
        }
      }
    }
    void load();
    return () => { active = false; window.clearTimeout(timer); };
  }, [id, reload]);

  function refresh() {
    if (pending.length) return;
    setLoading(true);
    setPlanning(false);
    setLoadError(false);
    setCheckError(false);
    setReload(value => value + 1);
  }

  function check(change: Check) {
    if (loading || loadError) return;
    if (pending.length === 0) setCheckError(false);
    setPending(previous => [...previous, change]);
    // The server versions the whole plan, so each write needs the previous response.
    writes.current = writes.current.then(async () => {
      try {
        const current = confirmed.current;
        if (!current?.shopping.items.some(item => item.key === change.key)) {
          if (mounted.current) setCheckError(true);
          return;
        }
        const saved = await checkPlanShopping(current.plan, change.key, change.checked);
        if (!saved.plan.shopping) throw new Error('Missing shopping checklist');
        confirmed.current = { plan: saved, shopping: saved.plan.shopping };
        if (mounted.current) setSnapshot(confirmed.current);
      } catch {
        // A failed response can follow a successful write. Reconcile before sending the next one.
        try {
          const latest = await loadChecklist(id);
          confirmed.current = latest;
          if (!mounted.current) return;
          setSnapshot(latest);
          setPricingPlan(latest?.plan ?? null);
          if (!latest) {
            setPlanning(true);
            setLoading(true);
            setReload(value => value + 1);
          }
          if (!latest?.shopping.items.some(item => item.key === change.key)
            || latest.shopping.checkedKeys.includes(change.key) !== change.checked) setCheckError(true);
        } catch {
          confirmed.current = null;
          if (mounted.current) {
            setCheckError(true);
            setLoadError(true);
          }
        }
      } finally {
        if (mounted.current) setPending(previous => previous.filter(entry => entry !== change));
      }
    });
  }

  const checkedKeys = new Set(snapshot?.shopping.checkedKeys);
  for (const change of pending) {
    if (change.checked) checkedKeys.add(change.key);
    else checkedKeys.delete(change.key);
  }

  return { snapshot, pricingPlan, checkedKeys, pending, planning, loading, loadError, checkError, refresh, check };
}
