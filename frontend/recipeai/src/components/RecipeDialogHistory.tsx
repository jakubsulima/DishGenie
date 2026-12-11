import { useEffect, useId, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/** Local dialogs get their own same-route entry, so Back closes the top dialog. */
export default function RecipeDialogHistory({ open, onClose }: { open: boolean; onClose: () => boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  const token = useId();
  const pushed = useRef(false);
  const seen = useRef(false);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const stack: string[] = location.state?.recipeDialogs ?? [];
    if (!open) {
      if (seen.current && stack.at(-1) === token) {
        seen.current = false; pushed.current = false; void navigate(-1);
      }
      return;
    }
    if (!pushed.current) {
      pushed.current = true;
      void navigate({ pathname: location.pathname, search: location.search, hash: location.hash }, {
        state: { ...location.state, recipeDialogs: [...stack, token] }, preventScrollReset: true,
      });
    } else if (stack.includes(token)) {
      seen.current = true;
    } else if (seen.current) {
      seen.current = false;
      if (closeRef.current()) pushed.current = false;
      else void navigate(1);
    }
  }, [open, location, navigate, token]);
  useEffect(() => () => {
    if (seen.current && window.history.state?.usr?.recipeDialogs?.at(-1) === token) {
      seen.current = false; void navigate(-1);
    }
  }, [navigate, token]);
  return null;
}
