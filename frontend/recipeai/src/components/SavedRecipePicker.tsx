import { useEffect, useState } from 'react';
import { useLanguage } from '../context/languageContext';
import { listPlannerRecipes } from '../lib/plannerRecipes';
import type { LibraryRecipe } from '../lib/recipe';
import PlannerDialog from './PlannerDialog';
import RecipeReader from './RecipeReader';
import { recipePrimary } from './RecipeActions';

export default function SavedRecipePicker({ onChoose, onClose, initialServings }: { onChoose: (recipe: LibraryRecipe, servings: number) => void; onClose: () => void; initialServings?: number }) {
  const { t } = useLanguage();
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
  return <PlannerDialog open title={t('Choose a saved recipe')} onClose={onClose}>
    <label className="block text-sm font-semibold">{t('Search my recipes')}<input className="my-2 min-h-12 w-full rounded-lg border border-primary/20 px-3"
      value={query} onChange={event => { setQuery(event.target.value); setPreview(null); }} /></label>
    {error ? <div role="alert">{t('Could not load saved recipes.')} <button type="button" className="min-h-11 underline" onClick={() => setRetry(value => value + 1)}>{t('Retry')}</button></div>
      : !data ? <p role="status">{t('Loading recipes...')}</p>
      : <><ul className="divide-y divide-primary/10">{data.content.map(recipe => <li key={recipe.id}>
        <button type="button" className="min-h-12 w-full break-words py-3 text-left font-semibold" onClick={() => setPreview(recipe)}>{recipe.name} <span className="text-sm font-normal">· {recipe.timeToPrepare}</span></button>
      </li>)}</ul>{!data.content.length && <p>{t('No saved recipes found.')}</p>}
      <div className="flex justify-between gap-3"><button type="button" className="min-h-11 underline disabled:opacity-40" disabled={page === 0} onClick={() => setPage(value => value - 1)}>{t('Previous')}</button>
        <button type="button" className="min-h-11 underline disabled:opacity-40" disabled={data.last} onClick={() => setPage(value => value + 1)}>{t('Next')}</button></div></>}
    {preview && <PlannerDialog open recipeScreen title={t('Choose a saved recipe')} backLabel={t('Back to recipes')} onClose={() => setPreview(null)}>
      <RecipeReader key={preview.id} recipe={{ ...preview, id: String(preview.id), title: preview.name }} initialServings={initialServings ?? preview.servings} guardNavigation={false}
        primary={displayed => <button type="button" className={recipePrimary} onClick={() => onChoose(preview, displayed.servings ?? preview.servings)}>{t('Use this recipe')}</button>} />
    </PlannerDialog>}

  </PlannerDialog>;
}
