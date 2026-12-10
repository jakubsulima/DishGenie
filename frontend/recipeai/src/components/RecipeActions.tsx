import { useId, type ReactNode } from 'react';
import { useLanguage } from '../context/languageContext';

export const recipePrimary = 'min-h-12 rounded-xl bg-primary px-5 py-3 text-sm font-bold text-white disabled:opacity-50';
export const recipeSecondary = 'min-h-11 rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-primary/5 disabled:opacity-40';

export default function RecipeActions({ primary, children }: { primary?: ReactNode; children?: ReactNode }) {
  const { t } = useLanguage();
  const id = useId();
  return <div className="recipe-actions flex items-center justify-end gap-3">
    {primary && <div className="min-w-0 flex-1 [&>button]:w-full">{primary}</div>}
    {children && <div className="relative shrink-0">
      <button type="button" popoverTarget={id} className={`${recipeSecondary} border border-primary/20`}>{t('More')}</button>
      <div id={id} popover="auto" className="recipe-more m-auto max-h-[70dvh] w-[min(24rem,calc(100%-2rem))] overflow-y-auto rounded-2xl border border-primary/15 bg-background p-4 text-text shadow-xl [&>button]:block [&>button]:w-full">
        {children}
        <button type="button" popoverTarget={id} popoverTargetAction="hide" className={`${recipeSecondary} mt-2 border-t border-primary/10`}>{t('Close menu')}</button>
      </div>
    </div>}
  </div>;
}
