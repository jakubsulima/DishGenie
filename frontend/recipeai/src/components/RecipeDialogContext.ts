import { createContext, useContext, useEffect, type MutableRefObject } from 'react';

export const RecipeDialogContext = createContext<{
  footer: HTMLDivElement | null;
  closing: MutableRefObject<boolean>;
  registerGuard: (guard: () => boolean) => () => void;
} | null>(null);

export function useRecipeCloseGuard(guard: () => boolean) {
  const context = useContext(RecipeDialogContext);
  useEffect(() => context?.registerGuard(guard), [context, guard]);
}
