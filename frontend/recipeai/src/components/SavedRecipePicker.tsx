import { useEffect, useState } from 'react';
import { useLanguage } from '../context/languageContext';
import { listPlannerRecipes } from '../lib/plannerRecipes';
import type { LibraryRecipe } from '../lib/recipe';
import PlannerDialog from './PlannerDialog';
import RecipeWarnings from './RecipeWarnings';

export default function SavedRecipePicker({ onChoose, onClose }: { onChoose: (recipe: LibraryRecipe) => void; onClose: () => void }) {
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
    {preview && <section className="mt-4 rounded-xl bg-secondary/40 p-4">
      <h3 className="font-bold">{preview.name}</h3><p className="text-sm">{preview.timeToPrepare} · {t('{count} servings', { count: preview.servings })}</p>
      <ul className="my-3 list-disc pl-5 text-sm">{preview.ingredients.map((item, index) => <li key={index}>{item.name}</li>)}</ul>
      <RecipeWarnings recipe={preview} />
      <details className="my-2 text-sm"><summary className="min-h-11 cursor-pointer py-2">{t('Instructions')}</summary><ol className="list-decimal space-y-2 pl-5">{preview.instructions.map((step,index)=><li key={index}>{step}</li>)}</ol></details>
      <button type="button" className="min-h-12 rounded-lg bg-primary px-4 font-semibold text-white" onClick={() => onChoose(preview)}>{t('Use this recipe')}</button>
    </section>}
  </PlannerDialog>;
}
