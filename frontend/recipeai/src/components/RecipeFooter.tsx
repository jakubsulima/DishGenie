import { useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { RecipeDialogContext } from './RecipeDialogContext';

export default function RecipeFooter({ children }: { children: ReactNode }) {
  const dialog = useContext(RecipeDialogContext);
  return dialog ? dialog.footer && createPortal(children, dialog.footer) : <div>{children}</div>;
}
