import type { RecipeContent } from '../lib/recipe';
export default function RecipeWarnings({ recipe }: { recipe: Pick<RecipeContent, 'consistencyIssues'> }) {
  if (!recipe.consistencyIssues?.length) return null;
  return <ul className="my-3 space-y-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
    {recipe.consistencyIssues.map((issue, index) => <li key={`${issue.code}:${index}`}>{issue.message}</li>)}
  </ul>;
}
