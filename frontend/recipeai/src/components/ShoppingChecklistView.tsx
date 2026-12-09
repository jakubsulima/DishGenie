import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useLanguage } from '../context/languageContext';
import useShoppingScrollAnchor from '../hooks/useShoppingScrollAnchor';
import { shoppingQuantity } from '../lib/shoppingQuantity';
import type { ChecklistChange, ChecklistItem } from '../lib/shoppingChecklist';
import PlannerDialog from './PlannerDialog';
import PlannerMenu from './PlannerMenu';

type Editor = { item: ChecklistItem | null; name: string; amount: string; unit: string };
const field = 'mt-1 min-h-12 w-full rounded-lg border border-primary/20 px-3';

export default function ShoppingChecklistView({ items, checkedKeys, onChange, options, status, renderDetails, detailsBusy = false, detailsDirty = false, readOnly = false }: {
  items: ChecklistItem[]; checkedKeys: string[]; onChange: (change: ChecklistChange) => void;
  options?: ReactNode; status?: ReactNode; readOnly?: boolean; renderDetails?: (item: ChecklistItem) => ReactNode; detailsBusy?: boolean; detailsDirty?: boolean;
}) {
  const { t, locale } = useLanguage();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [undo, setUndo] = useState<{ key: string; checked: boolean; name: string } | null>(null);
  const checked = new Set(checkedKeys);
  const remaining = items.filter(item => !checked.has(item.key));
  const done = items.filter(item => checked.has(item.key));
  const rememberRow = useShoppingScrollAnchor();
  const list = useRef<HTMLDivElement>(null);
  const nextFocus = useRef<string | null>(null);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), 6000);
    return () => window.clearTimeout(timer);
  }, [undo]);

  useLayoutEffect(() => {
    if (!nextFocus.current) return;
    const row = Array.from(list.current?.querySelectorAll<HTMLElement>('[data-shopping-line]') ?? [])
      .find(row => row.dataset.shoppingLine === nextFocus.current);
    const target = row?.closest('details:not([open])')?.querySelector('summary') ?? row?.querySelector('input');
    if (document.activeElement === document.body && target instanceof HTMLElement) target.focus({ preventScroll: true });
    nextFocus.current = null;
  });

  function toggle(item: ChecklistItem) {
    rememberRow(item.key); nextFocus.current = item.key;
    onChange({ action: 'CHECK', key: item.key, checked: !checked.has(item.key) });
    setUndo({ key: item.key, checked: checked.has(item.key), name: item.name });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || !editor.name.trim() || detailsBusy || detailsDirty && !window.confirm(t('Discard unfinished changes?'))) return;
    const amount = editor.amount.trim() ? Number(editor.amount.replace(',', '.')) : null;
    if (amount !== null && (!Number.isFinite(amount) || amount <= 0)) return;
    const values = { name: editor.name.trim(), amount, unit: editor.unit.trim() || null };
    onChange(editor.item ? { action: 'EDIT', key: editor.item.key, ...values } : { action: 'ADD', ...values });
    setEditor(null);
  }

  function rows(entries: ChecklistItem[]) {
    return <ul className="divide-y divide-primary/10">{entries.map(item => {
      const quantity = shoppingQuantity(item.amount, item.unit, locale);
      return <li key={item.key} data-shopping-line={item.key} className="flex min-h-14 items-start gap-2 py-1">
        <label className="flex min-h-12 min-w-11 cursor-pointer items-center justify-center">
          <input type="checkbox" className="size-5 accent-primary" aria-label={item.name} checked={checked.has(item.key)} disabled={readOnly}
            onChange={() => toggle(item)} />
        </label>
        <button type="button" className="flex min-h-12 min-w-0 flex-1 items-baseline justify-between gap-3 py-3 text-left disabled:opacity-70"
          disabled={readOnly && !renderDetails} aria-label={t('Edit {name}', { name: item.name })}
          onClick={() => setEditor({ item, name: item.name, amount: item.amount === null ? '' : String(item.amount), unit: item.unit ?? '' })}>
          <span className={`min-w-0 break-words font-semibold ${checked.has(item.key) ? 'text-primary/55 line-through' : ''}`}>{item.name}</span>
          <span className={`shrink-0 text-right text-sm ${item.needsReview ? 'text-amber-800' : 'text-primary/70'}`}>
            {quantity}{item.needsReview && <span className="block text-xs">{t('Check quantity')}</span>}
          </span>
        </button>
      </li>;
    })}</ul>;
  }

  return <div ref={list} className="space-y-3 pb-6">
    <div className="flex min-h-11 items-center justify-between gap-3">
      <p className="text-sm font-semibold" role="status">{t('{count} left', { count: remaining.length })}</p>
      {options && <PlannerMenu modal label={t('List options')}>{options}</PlannerMenu>}
    </div>
    {status}
    {remaining.length ? rows(remaining) : <p className="py-6 text-sm text-primary/65">{t(items.length ? 'All items checked' : 'Your shopping list is empty.')}</p>}
    {done.length > 0 && <details className="border-t border-primary/10">
      <summary className="min-h-12 cursor-pointer py-3 text-sm font-semibold">{t('Checked items')} · {done.length}</summary>
      {rows(done)}
    </details>}
    {!readOnly && <div className="pt-3">
      <button type="button" className="min-h-12 w-full rounded-xl bg-primary px-4 py-3 font-semibold text-white"
        onClick={() => { setUndo(null); setEditor({ item: null, name: '', amount: '', unit: '' }); }}>＋ {t('Add product')}</button>
    </div>}
    {undo && !editor && !readOnly && <div className="flex items-center justify-between gap-3 rounded-xl bg-primary px-4 py-2 text-sm text-white" role="status">
      <span className="min-w-0 truncate">{undo.name}</span>
      <button type="button" className="min-h-11 underline" onClick={() => { onChange({ action: 'CHECK', key: undo.key, checked: undo.checked }); setUndo(null); }}>{t('Undo')}</button>
      <button type="button" className="min-h-11 min-w-11" aria-label={t('Close')} onClick={() => setUndo(null)}>×</button>
    </div>}
    <PlannerDialog sheet open={editor !== null} title={t(editor?.item ? 'Edit product' : 'Add product')} onClose={() => { if (!detailsBusy && (!detailsDirty || window.confirm(t('Discard unfinished changes?')))) setEditor(null); }}>
      {editor?.item && renderDetails?.(editor.item)}
      {editor && !readOnly && <form className="space-y-4" onSubmit={save}>
        <fieldset disabled={detailsBusy} className="space-y-4">
        <label className="block text-sm font-semibold">{t('Name')}<input required maxLength={100} value={editor.name} className={field}
          onChange={event => setEditor({ ...editor, name: event.target.value })} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm">{t('Amount (optional)')}<input type="number" inputMode="decimal" min="0.001" step="any" value={editor.amount} className={field}
            onChange={event => setEditor({ ...editor, amount: event.target.value })} /></label>
          <label className="block text-sm">{t('Unit')}<input maxLength={50} value={editor.unit} placeholder={t('e.g. g, ml, pcs')} className={field}
            onChange={event => setEditor({ ...editor, unit: event.target.value })} /></label>
        </div>
        <button type="submit" className="min-h-12 w-full rounded-xl bg-primary px-4 py-3 font-semibold text-white">{t(editor.item ? 'Save' : 'Add')}</button>
        {editor.item && <button type="button" className="min-h-11 w-full text-sm font-semibold text-red-700"
          onClick={() => { if (detailsBusy || detailsDirty && !window.confirm(t('Discard unfinished changes?'))) return; onChange({ action: 'REMOVE', key: editor.item!.key }); setUndo(null); setEditor(null); }}>{t('Remove product')}</button>}
        </fieldset>
      </form>}
    </PlannerDialog>
  </div>;
}
