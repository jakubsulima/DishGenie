import { useCallback, useContext, useEffect, useId, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { UNSAFE_DataRouterContext, useBlocker } from 'react-router-dom';
import { useLanguage } from '../context/languageContext';
import { scaleRecipe, type RecipeView } from '../lib/recipe';
import type { PlanRecipe } from '../lib/mealPlans';
import RecipeDetails from './RecipeDetails';
import RecipeSnapshotEditor from './RecipeSnapshotEditor';
import RecipeActions, { recipePrimary, recipeSecondary } from './RecipeActions';
import { RecipeDialogContext, useRecipeCloseGuard } from './RecipeDialogContext';

function DraftNavigationGuard({ dirty }: { dirty: boolean }) {
  const { t } = useLanguage();
  const dialog = useContext(RecipeDialogContext);
  const blocker = useBlocker(() => dirty && !dialog?.closing.current);
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm(t('Discard unfinished changes?'))) blocker.proceed();
    else blocker.reset();
  }, [blocker, t]);
  return null;
}

function recipeDraft(recipe: RecipeView, servings: number): PlanRecipe {
  const scaled = scaleRecipe(recipe, servings);
  return { ...scaled, description: scaled.description ?? '', servings,
    ingredients: scaled.ingredients.map(item => ({ ...item, amount: typeof item.amount === 'number' ? item.amount
      : item.amount != null && item.amount.trim() !== '' ? Number(item.amount.replace(',', '.')) : NaN })),
    nutrition: scaled.nutrition ? Object.fromEntries(Object.entries(scaled.nutrition).map(([key, value]) => [key, value == null || value === '' || !Number.isFinite(Number(value)) ? null : Number(value)])) : null };
}

export default function RecipeReader({ recipe, initialServings = recipe.servings, previewOnly = false, onSave, onEdit,
  actions, primary, onDraftChange, guardNavigation = true, children, beforeContent, initialEditing = false, disabled = false, onServingsChange, persistServings = false, onReload, saveError,
}: {
  recipe: RecipeView; initialServings?: number; previewOnly?: boolean;
  onSave?: (recipe: PlanRecipe) => Promise<RecipeView>;
  onEdit?: (recipe: PlanRecipe) => void;
  onReload?: () => Promise<void>; saveError?: string;
  actions?: ReactNode; primary?: ReactNode | ((recipe: RecipeView) => ReactNode);
  onDraftChange?: (dirty: boolean) => void; guardNavigation?: boolean; children?: ReactNode;
  beforeContent?: ReactNode; initialEditing?: boolean; disabled?: boolean; persistServings?: boolean; onServingsChange?: (servings: number) => void;
}) {
  const { t } = useLanguage();
  const dialog = useContext(RecipeDialogContext);
  const dataRouter = useContext(UNSAFE_DataRouterContext);
  const formId = useId();
  const [source, setSource] = useState(recipe);
  const [sourceServings, setSourceServings] = useState(initialServings);
  const [servings, setServings] = useState(initialServings);
  const [draft, setDraft] = useState<PlanRecipe | null>(() => initialEditing && initialServings ? recipeDraft(recipe, initialServings) : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dirty = Boolean(draft) || Boolean(persistServings && onSave && !previewOnly && servings !== sourceServings);
  const sourceChanged = JSON.stringify(source) !== JSON.stringify(recipe) || sourceServings !== initialServings;
  if (sourceChanged && !dirty && !busy) {
    setSource(recipe);
    setSourceServings(initialServings);
    setServings(initialServings);
  }
  const stale = sourceChanged && dirty;
  const displayed = servings && source.servings ? scaleRecipe(source, servings) : source;
  const canClose = useCallback(() => !busy && (!dirty || window.confirm(t('Discard unfinished changes?'))), [busy, dirty, t]);
  useRecipeCloseGuard(canClose);
  useEffect(() => { onDraftChange?.(dirty); }, [dirty, onDraftChange]);
  useEffect(() => () => onDraftChange?.(false), [onDraftChange]);
  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, busy]);

  async function save() {
    if (!onSave || !servings || busy || stale || disabled) return;
    const next = draft ?? recipeDraft(source, servings);
    const instructions = next.instructions.map(line => line.trim()).filter(Boolean);
    if (!next.name.trim() || !next.timeToPrepare.trim() || !instructions.length || !next.ingredients.length
      || !Number.isInteger(next.servings) || next.servings < 1 || next.servings > 100
      || next.ingredients.some(item => !item.name.trim() || !item.unit.trim() || !Number.isFinite(item.amount) || item.amount <= 0)) {
      setError(t('Enter a name, preparation time, ingredients and instructions.')); return;
    }
    setBusy(true); setError('');
    try {
      const saved = await onSave({ ...next, name: next.name.trim(), instructions });
      setDraft(null); setSource(saved); setSourceServings(saved.servings); setServings(saved.servings);
    } catch (failure) {
      setError(failure instanceof Error ? t(failure.message) : t('Could not save this recipe. Your meal is unchanged. Retry.'));
    } finally { setBusy(false); }
  }

  const canEdit = Boolean((onSave || onEdit) && source.servings && !previewOnly);
  const hasActions = Boolean(canEdit || draft || dirty || actions);
  const footer = <RecipeActions primary={draft || dirty
    ? <button type="submit" form={formId} disabled={!onSave || busy || stale || disabled} className={recipePrimary}>{t(busy ? 'Saving…' : draft ? 'Save recipe for {count} servings' : 'Save serving changes', { count: draft?.servings ?? servings ?? 0 })}</button>
    : typeof primary === 'function' ? primary(displayed) : primary}>
    {hasActions && (draft ? <button type="button" className={recipeSecondary} disabled={busy} onClick={() => {
      if (!canClose()) return; setDraft(null); setServings(initialServings); setError('');
    }}>{t('Discard changes')}</button> : <>
      {canEdit && <button type="button" className={recipeSecondary} disabled={busy || disabled} onClick={event => {
        event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover?.();
        if (!servings) return;
        const next = recipeDraft(source, servings);
        if (onEdit) onEdit(next); else setDraft(next);
      }}>{t('Edit recipe')}</button>}
      {dirty ? <button type="button" className={recipeSecondary} onClick={() => { setServings(initialServings); setError(''); }}>{t('Discard changes')}</button> : actions}
    </>)}
  </RecipeActions>;

  const hasFooter = Boolean(hasActions || primary || dirty || draft);
  return <div className={`recipe-reader min-w-0 ${!dialog && hasFooter ? 'pb-28' : ''}`}>
    {guardNavigation && dataRouter && <DraftNavigationGuard dirty={dirty || busy} />}
    {beforeContent}
    {error && <div role="alert" className="mb-4 rounded-xl bg-red-50 p-3 text-sm text-red-800"><p>{saveError ? t(saveError) : error}</p>
      {onReload && <button type="button" className={recipeSecondary} disabled={busy} onClick={() => { setBusy(true); void onReload().catch(() => setError(t('Failed to load recipe.'))).finally(() => setBusy(false)); }}>{t('Reload saved recipe')}</button>}
    </div>}
    {stale && <p role="alert" className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{t('This meal changed while you were editing. Your draft is kept. Reopen the editor to edit the current meal.')}</p>}
    {stale && draft && <details className="mb-4 rounded-xl border border-primary/20 p-3"><summary className="min-h-11 cursor-pointer py-2">{t('Latest saved recipe')}</summary><RecipeDetails recipe={recipe} servings={initialServings} /><button type="button" className={recipeSecondary} onClick={() => { setSource(recipe); setSourceServings(initialServings); setDraft({ ...draft, nutrition: JSON.stringify(draft.ingredients) === JSON.stringify(scaleRecipe(recipe, draft.servings).ingredients) ? draft.nutrition : null }); setError(''); }}>{t('Keep my draft using this version')}</button></details>}
    <form id={formId} onSubmit={event => { event.preventDefault(); void save(); }}>
      {draft ? <fieldset disabled={busy} className="min-w-0">
        <h1 className="mb-4 text-2xl font-bold">{t('Edit recipe')}</h1>
        <RecipeSnapshotEditor recipe={draft} onChange={next => {
          setError(''); setDraft({ ...next, nutrition: JSON.stringify(next.ingredients) !== JSON.stringify(draft.ingredients) ? null : next.nutrition });
        }} />
      </fieldset> : <RecipeDetails recipe={source} servings={servings} previewOnly={previewOnly}
        onServingsChange={source.servings && !busy ? next => { setServings(next); onServingsChange?.(next); } : undefined}>{children}</RecipeDetails>}
    </form>
    {hasFooter && (dialog?.footer ? createPortal(footer, dialog.footer) : !dialog && <div className="fixed inset-x-0 bottom-0 z-30 border-t border-primary/10 bg-background px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]"><div className="mx-auto max-w-5xl">{footer}</div></div>)}
  </div>;
}
