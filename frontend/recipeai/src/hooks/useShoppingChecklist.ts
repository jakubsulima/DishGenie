import { useCallback, useEffect, useRef, useState } from 'react';
import { getMealPlan, type MealPlan } from '../lib/mealPlans';
import { applyChecklistCommands, sendChecklistCommand, type ChecklistChange, type ChecklistCommand } from '../lib/shoppingChecklist';

type Cache = { plan: MealPlan; commands: ChecklistCommand[] };
type Failure = 'offline' | 'conflict' | 'storage' | null;

export default function useShoppingChecklist(initial: MealPlan, account: string) {
  const key = `recipeai-checklist-v1:${account}:${initial.id}`;
  const [cache, setCache] = useState<Cache>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as Cache | null;
      if (saved?.plan.id === initial.id && Array.isArray(saved.commands))
        return { plan: saved.plan.version > initial.version ? saved.plan : initial, commands: saved.commands };
    } catch { /* Start from the server snapshot when local data is unavailable. */ }
    return { plan: initial, commands: [] };
  });
  const current = useRef(cache);
  const sending = useRef(false);
  const mounted = useRef(false);
  const conflict = useRef(false);
  const [failure, setFailure] = useState<Failure>(null);

  const commit = useCallback((next: Cache) => {
    // Keep an acknowledged version if a replay returns an older response.
    current.current = next;
    try { localStorage.setItem(key, JSON.stringify(next)); }
    catch { if (mounted.current) setFailure('storage'); }
    if (mounted.current) setCache(next);
  }, [key]);

  const flush = useCallback(async () => {
    if (sending.current || conflict.current) return;
    sending.current = true;
    try {
      while (current.current.commands.length) {
        let command = current.current.commands[0];
        if (command.version === undefined) {
          command = { ...command, version: current.current.plan.version };
          commit({ ...current.current, commands: [command, ...current.current.commands.slice(1)] });
        }
        try {
          const saved = await sendChecklistCommand(initial.id, command);
          commit({ plan: saved.version >= current.current.plan.version ? saved : current.current.plan,
            commands: current.current.commands.filter(item => item.requestId !== command.requestId) });
          if (mounted.current) setFailure(null);
        } catch (error) {
          const status = error && typeof error === 'object' && 'status' in error ? Number(error.status) : 0;
          if ([400, 403, 404, 409, 422].includes(status)) {
            conflict.current = true;
            try { commit({ ...current.current, plan: await getMealPlan(initial.id) }); } catch { /* Keep saved choices. */ }
            if (mounted.current) setFailure('conflict');
          } else if (mounted.current) setFailure('offline');
          break;
        }
      }
    } finally { sending.current = false; }
  }, [commit, initial.id]);

  useEffect(() => {
    mounted.current = true;
    void flush();
    const online = () => void flush();
    window.addEventListener('online', online);
    return () => { mounted.current = false; window.removeEventListener('online', online); };
  }, [flush]);

  function change(change: ChecklistChange) {
    commit({ ...current.current, commands: [...current.current.commands, { requestId: crypto.randomUUID(), change }] });
    void flush();
  }

  async function retry() {
    if (sending.current) return;
    if (conflict.current) {
      try {
        const latest = await getMealPlan(initial.id);
        commit({ plan: latest, commands: current.current.commands.map(command => ({ ...command, version: undefined })) });
        conflict.current = false;
      } catch { setFailure('offline'); return; }
    }
    setFailure(null); void flush();
  }

  async function discard() {
    if (sending.current) return;
    try { commit({ plan: await getMealPlan(initial.id), commands: [] }); conflict.current = false; setFailure(null); }
    catch { setFailure('offline'); }
  }

  function adopt(saved: MealPlan) {
    if (saved.id === initial.id && !sending.current && !current.current.commands.length && saved.version >= current.current.plan.version)
      commit({ plan: saved, commands: [] });
  }
  return { adopt, plan: applyChecklistCommands(cache.plan, cache.commands), pending: cache.commands.length > 0, failure, change, retry, discard };
}
