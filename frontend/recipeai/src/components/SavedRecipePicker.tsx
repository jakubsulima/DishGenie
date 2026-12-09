import { useEffect, useState } from 'react';
import { useLanguage } from '../context/languageContext';
import { listPlannerRecipes } from '../lib/plannerRecipes';
import { recipeQuantity, type LibraryRecipe } from '../lib/recipe';
import PlannerDialog from './PlannerDialog';
import RecipeWarnings from './RecipeWarnings';

type Props = { onClose: () => void } & (
  | { onChoose: (recipe: LibraryRecipe) => void; onChooseMany?: never; maxSelection?: never }
  | { onChooseMany: (recipes: LibraryRecipe[]) => void; maxSelection: number; onChoose?: never }
);

export default function SavedRecipePicker(props: Props) {
  const { t, locale } = useLanguage();
  const multiple = props.onChooseMany !== undefined;
  const limit = props.maxSelection ?? 1;
  const [selected, setSelected] = useState<LibraryRecipe[]>([]);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ content: LibraryRecipe[]; last: boolean } | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [preview, setPreview] = useState<LibraryRecipe | null>(null);
  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(query); setPage(0); }, 250);
    return () => window.clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    const request = new AbortController(); setData(null); setError(false);
    void listPlannerRecipes(search, page, request.signal).then(result => { if (!request.signal.aborted) setData(result); })
      .catch(() => { if (!request.signal.aborted) setError(true); });
    return () => request.abort();
  }, [search, page, retry]);

  const isSelected = (recipe: LibraryRecipe) => selected.some(item => item.id === recipe.id);
  const toggle = (recipe: LibraryRecipe) => setSelected(current => current.some(item => item.id === recipe.id)
    ? current.filter(item => item.id !== recipe.id) : current.length < limit ? [...current, recipe] : current);
  const full = selected.length >= limit;
  const action = 'min-h-12 rounded-lg bg-primary px-4 py-3 font-semibold text-white disabled:opacity-40';

  const footer = preview ? multiple
    ? <button type="button" className={action} disabled={full && !isSelected(preview)} onClick={() => toggle(preview)}>
        {t(isSelected(preview) ? 'Deselect recipe' : 'Select recipe')}
      </button>
    : <button type="button" className={action} onClick={() => props.onChoose?.(preview)}>{t('Use this recipe')}</button>
    : multiple && <button type="button" className={action} disabled={!selected.length || selected.length > limit}
        onClick={() => props.onChooseMany?.(selected)}>{t('Add selected recipes ({count})', { count: selected.length })}</button>;

  return <PlannerDialog key={preview ? 'preview' : 'list'} open sheet={!preview} recipeScreen={Boolean(preview)}
    title={preview?.name ?? t(multiple ? 'Choose saved recipes' : 'Choose a saved recipe')}
    backLabel={preview ? t('Back to saved recipes') : undefined}
    onClose={() => preview ? setPreview(null) : props.onClose()} footer={footer}>
    {preview ? <>
      {multiple && <p role="status" className="mb-3 text-sm font-semibold">{t('Selected: {count} of {limit}', { count: selected.length, limit })}</p>}
      <p className="mb-3 text-sm">{preview.timeToPrepare} · {t('{count} servings', { count: preview.servings })}</p>
      {preview.description && <p className="mb-4">{preview.description}</p>}
      <RecipeWarnings recipe={preview} />
      <h3 className="font-bold">{t('Ingredients')}</h3>
      <ul className="mb-5 divide-y divide-primary/10">{preview.ingredients.map((item, index) => <li key={index} className="flex justify-between gap-4 py-2.5">
        <span className="min-w-0 break-words">{item.name}</span><span className="shrink-0">{recipeQuantity(item.amount, item.unit, locale)}</span>
      </li>)}</ul>
      <h3 className="font-bold">{t('Instructions')}</h3>
      <ol className="list-decimal space-y-3 pl-5 pt-2">{preview.instructions.map((step, index) => <li key={index}>{step}</li>)}</ol>
    </> : <>
      {multiple && <>
        <p role="status" className="font-semibold">{t('Selected: {count} of {limit}', { count: selected.length, limit })}</p>
        <p className="mb-2 text-sm text-primary/70">{t('Select recipes for the available meals. Click a name to preview.')}</p>
        {full && <p className="mb-2 text-sm">{t('All available meals are selected. Uncheck a recipe to choose another.')}</p>}
        {selected.length > 0 && <button type="button" className="mb-2 min-h-11 text-sm underline" onClick={() => setSelected([])}>{t('Clear selection')}</button>}
      </>}
      <label className="block text-sm font-semibold">{t('Search my recipes')}<input className="my-2 min-h-12 w-full rounded-lg border border-primary/20 px-3"
        value={query} onChange={event => setQuery(event.target.value)} /></label>
      {error ? <div role="alert">{t('Could not load saved recipes.')} <button type="button" className="min-h-11 underline" onClick={() => setRetry(value => value + 1)}>{t('Retry')}</button></div>
        : !data ? <p role="status">{t('Loading recipes...')}</p>
        : <><ul className="divide-y divide-primary/10">{data.content.map(recipe => <li key={recipe.id} className="flex items-center gap-2">
          {multiple && <label className="flex min-h-12 min-w-11 shrink-0 items-center justify-center">
            <input type="checkbox" aria-label={t('Select {name}', { name: recipe.name })} className="h-5 w-5 accent-primary"
              checked={isSelected(recipe)} disabled={full && !isSelected(recipe)} onChange={() => toggle(recipe)} />
          </label>}
          <button type="button" className="min-h-12 min-w-0 flex-1 break-words py-3 text-left font-semibold hover:underline"
            onClick={() => setPreview(recipe)}>{recipe.name} <span className="text-sm font-normal">· {recipe.timeToPrepare}</span></button>
        </li>)}</ul>{!data.content.length && <p>{t('No saved recipes found.')}</p>}
        <div className="flex justify-between gap-3"><button type="button" className="min-h-11 underline disabled:opacity-40" disabled={page === 0} onClick={() => setPage(value => value - 1)}>{t('Previous')}</button>
          <button type="button" className="min-h-11 underline disabled:opacity-40" disabled={data.last} onClick={() => setPage(value => value + 1)}>{t('Next')}</button></div></>}
    </>}
  </PlannerDialog>;
}
