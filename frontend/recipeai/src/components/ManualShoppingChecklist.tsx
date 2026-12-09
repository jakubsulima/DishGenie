import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useUser } from '../context/context';
import { useLanguage } from '../context/languageContext';
import { createShoppingListItemId, fetchShoppingList, syncShoppingList, type ShoppingListItem } from '../lib/shoppingList';
import type { ChecklistChange } from '../lib/shoppingChecklist';
import ShoppingChecklistView from './ShoppingChecklistView';

type Saved = { items: ShoppingListItem[]; pending: boolean };
export default function ManualShoppingChecklist({ options }: { options: ReactNode }) {
  const { user } = useUser();
  const { t } = useLanguage();
  const storageKey = `recipeai-manual-checklist-v1:${user?.id ?? 'session'}`;
  const [saved, setSaved] = useState<Saved>(() => {
    try { return JSON.parse(localStorage.getItem(storageKey) ?? 'null') ?? { items: [], pending: false }; }
    catch { return { items: [], pending: false }; }
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const latest = useRef(saved);
  const writes = useRef(Promise.resolve());
  const mounted = useRef(false);
  function store(next: Saved) {
    latest.current = next;
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Keep the in-memory draft. */ }
    if (mounted.current) setSaved(next);
  }
  async function send(items: ShoppingListItem[]) {
    try {
      const result = await syncShoppingList(items);
      if (latest.current.items === items) store({ items: result, pending: false });
      if (mounted.current) setError(false);
    } catch { if (mounted.current) setError(true); }
  }
  useEffect(() => {
    mounted.current = true;
    void (async () => {
      try {
        if (latest.current.pending) await send(latest.current.items);
        else store({ items: await fetchShoppingList(), pending: false });
      } catch { if (mounted.current) setError(true); }
      finally { if (mounted.current) setLoading(false); }
    })();
    const online = () => { if (latest.current.pending) { writes.current = writes.current.then(() => send(latest.current.items)); } };
    window.addEventListener('online', online);
    return () => { mounted.current = false; window.removeEventListener('online', online); };
    // The parent remounts this component when the account changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  function change(change: ChecklistChange) {
    let items = [...latest.current.items];
    if (change.action === 'ADD') items.push({ id: createShoppingListItemId(), name: change.name, amount: change.amount,
      unit: change.unit, checked: false, createdAt: new Date().toISOString() });
    else if (change.action === 'REMOVE') items = items.filter(item => item.id !== change.key);
    else items = items.map(item => item.id !== change.key ? item : change.action === 'CHECK'
      ? { ...item, checked: change.checked } : { ...item, name: change.name, amount: change.amount, unit: change.unit });
    store({ items, pending: true });
    writes.current = writes.current.then(() => send(items));
  }
  return <section className="mx-auto max-w-4xl px-4 pt-5 text-primary sm:pt-8">
    <h1 className="mb-2 text-2xl font-bold">{t('Shopping list')}</h1>
    <ShoppingChecklistView items={saved.items.map(item => ({ key: item.id, name: item.name,
      amount: item.amount === null || item.amount === undefined ? null : Number(item.amount), unit: item.unit ?? '',
      usedFromFridge: 0, slotIds: [], needsReview: false, manual: true }))}
      checkedKeys={saved.items.filter(item => item.checked).map(item => item.id)} onChange={change} options={options} readOnly={loading}
      status={error ? <div role="alert" className="rounded-lg bg-amber-50 p-3 text-sm">{t('Could not sync latest changes. They are still saved locally.')}
        <button type="button" className="ml-2 min-h-11 underline" onClick={() => void send(latest.current.items)}>{t('Retry')}</button>
      </div> : loading ? <p role="status">{t('Loading shopping list...')}</p> : null} />
  </section>;
}
