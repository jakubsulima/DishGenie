import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLanguage } from '../context/languageContext';
import type { MealPlan } from '../lib/mealPlans';
import { createShoppingChecklist, previewShoppingChecklist, type ChecklistPreview, type StockChoice } from '../lib/shoppingChecklist';
import { shoppingQuantity } from '../lib/shoppingQuantity';
import PlannerDialog from './PlannerDialog';

export default function PlanChecklistAction({ plan, disabled = false, archived = false }: { plan: MealPlan; disabled?: boolean; archived?: boolean }) {
  const { t, locale } = useLanguage();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [review, setReview] = useState<ChecklistPreview | null>(null);
  const [choices, setChoices] = useState<Record<string, { decision: 'CHECK' | 'HOME' | 'BUY'; amount: string; unit: string }>>({});
  const [previewFailed, setPreviewFailed] = useState(false);
  const path = `/ShoppingList?plan=${encodeURIComponent(plan.id)}`;
  const style = 'inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-primary px-6 py-3 text-sm font-bold text-white disabled:opacity-50 sm:w-auto';
  async function create(stockChoices: StockChoice[] = [], snapshot?: ChecklistPreview) {
    setBusy(true); setError(false);
    try { await createShoppingChecklist(snapshot ? { ...plan, version: snapshot.version } : plan, stockChoices, snapshot?.inventoryFingerprint); navigate(path); }
    catch { setError(true); }
    finally { setBusy(false); }
  }
  async function start() {
    setBusy(true); setError(false); setPreviewFailed(false);
    try {
      const preview = await previewShoppingChecklist(plan);
      if (preview.items.some(item => item.needsReview)) { setChoices({}); setReview(preview); }
      else await create([], preview);
    } catch { setError(true); setPreviewFailed(true); }
    finally { setBusy(false); }
  }
  const reviewed = Object.entries(choices).filter(([, choice]) => choice.decision !== 'CHECK');
  const valid = reviewed.every(([, choice]) => choice.decision === 'HOME' || Number.isFinite(Number(choice.amount)) && Number(choice.amount) > 0 && choice.unit.trim());
  return <div className="simple-plan-actions mt-5 text-right">
    {plan.plan.shopping?.frozen || archived ? <Link className={style} to={path}>{t('Open shopping list')} →</Link>
      : <button type="button" className={style} disabled={disabled || busy || !plan.plan.slots.some(slot => slot.recipe && !slot.skipped)
          || plan.plan.slots.some(slot => !slot.skipped && !slot.recipe)} onClick={() => void start()}>{t(busy ? 'Creating shopping list…' : 'Create shopping list')}</button>}
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{t('Could not create the list. Refresh the meal plan and try again.')}</p>}
    {previewFailed && <button type="button" className="min-h-11 text-sm underline" disabled={busy} onClick={() => void create()}>{t('Create without checking home stock')}</button>}
    {review && <PlannerDialog open title={t('Check uncertain home stock')} onClose={() => { if (!busy) { setReview(null); setError(false); } }}>
      <p className="mb-4 text-left text-sm">{t('These quantities are uncertain. You can skip this step. Your fridge stock will not change.')}</p>
      <div className="space-y-4 text-left">{review.items.filter(item => item.needsReview).map(item => {
        const choice = choices[item.key] ?? { decision: 'CHECK' as const, amount: item.amount === null ? '' : String(item.amount), unit: item.unit ?? '' };
        const update = (patch: Partial<typeof choice>) => setChoices(current => ({ ...current, [item.key]: { ...choice, ...patch } }));
        return <fieldset key={item.key} disabled={busy} className="rounded-lg border border-primary/15 p-3">
          <legend className="px-1 font-semibold">{item.name} · {shoppingQuantity(item.amount, item.unit, locale)}</legend>
          <label className="block text-sm">{t('Home stock decision')}<select className="my-2 min-h-12 w-full rounded-lg border border-primary/20 px-3" value={choice.decision} onChange={event => update({ decision: event.target.value as typeof choice.decision })}>
            <option value="CHECK">{t('Check later')}</option><option value="HOME">{t('I have enough')}</option><option value="BUY">{t('I need to buy')}</option>
          </select></label>
          {choice.decision === 'BUY' && <div className="grid grid-cols-2 gap-2">
            <label className="text-sm">{t('Amount to buy')}<input className="mt-1 min-h-12 w-full rounded-lg border border-primary/20 px-3" type="number" min="0.001" step="any" value={choice.amount} onChange={event => update({ amount: event.target.value })} /></label>
            <label className="text-sm">{t('Unit')}<input className="mt-1 min-h-12 w-full rounded-lg border border-primary/20 px-3" maxLength={50} value={choice.unit} onChange={event => update({ unit: event.target.value })} /></label>
          </div>}
        </fieldset>;
      })}</div>
      {error && <p role="alert" className="my-3 text-left text-sm text-red-700">{t('The plan or stock may have changed. Close this review and check again, or create without checking.')}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className={style} disabled={busy || !valid} onClick={() => void create(reviewed.map(([key, choice]) => choice.decision === 'HOME'
          ? { key, decision: 'HOME' } : { key, decision: 'BUY', amount: Number(choice.amount), unit: choice.unit }), review)}>{t(busy ? 'Creating shopping list…' : 'Create shopping list')}</button>
        <button type="button" className="min-h-12 px-3 text-sm underline" disabled={busy} onClick={() => void create()}>{t('Skip checking')}</button>
      </div>
    </PlannerDialog>}
  </div>;
}
