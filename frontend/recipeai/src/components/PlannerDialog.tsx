import { useEffect, useId, useRef, type ReactNode } from "react";
import { useLanguage } from "../context/languageContext";

// Keep children mounted when closed: recipe and price drafts survive view changes.
export default function PlannerDialog({ open, title, onClose, children, recipeScreen = false, sheet = false, footer, id, backLabel }: {
  open: boolean; title: string; onClose: () => void; children: ReactNode;
  recipeScreen?: boolean; sheet?: boolean; footer?: ReactNode; id?: string; backLabel?: string;
}) {
  const { t } = useLanguage();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const scrollable = recipeScreen || sheet;
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    if (scrollable) document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      dialog.close();
      if (scrollable) document.body.style.overflow = previousOverflow;
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [open, scrollable]);
  return <dialog id={id} ref={ref} aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose(); }}
    onKeyDown={event => {
      if (event.key !== "Tab") return;
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'))
        .filter(control => control.tabIndex >= 0 && control.getClientRects().length > 0);
      const first = controls[0], last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first && last) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last && first) { event.preventDefault(); first.focus(); }
    }}
    className={recipeScreen
      ? "m-0 h-dvh max-h-dvh w-full max-w-none overflow-hidden bg-white p-0 text-primary shadow-xl backdrop:bg-black/35 sm:m-auto sm:h-auto sm:max-h-[90dvh] sm:w-[calc(100%-3rem)] sm:max-w-3xl sm:rounded-2xl"
      : sheet ? "m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-md overflow-hidden rounded-2xl bg-white p-0 text-primary shadow-xl backdrop:bg-black/35"
      : "m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl overflow-y-auto rounded-xl bg-white p-5 text-primary shadow-xl backdrop:bg-black/35 sm:p-7"}>
    <div className={recipeScreen ? "flex h-full max-h-dvh flex-col sm:max-h-[90dvh]" : sheet ? "flex max-h-[85dvh] flex-col" : undefined}>
    <div className={scrollable ? "flex shrink-0 items-start justify-between gap-4 border-b border-primary/10 px-4 py-4 sm:px-6" : "mb-5 flex items-start justify-between gap-4"}>
      <div className="min-w-0">
        {backLabel && <button type="button" onClick={onClose} className="min-h-11 text-sm font-semibold">← {backLabel}</button>}
        <h2 id={titleId} className={`break-words ${backLabel ? "text-xs font-medium text-primary/60" : "text-xl font-bold"}`}>{title}</h2>
      </div>
      <button type="button" autoFocus={open} onClick={onClose} aria-label={t("Close")} className="min-h-11 min-w-11 shrink-0 rounded-lg border border-primary/20">×</button>
    </div>
    <div className={scrollable ? "min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6" : undefined}>{children}</div>
    {footer && <div className="shrink-0 border-t border-primary/10 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] [&>button]:w-full sm:px-6">{footer}</div>}
    </div>
  </dialog>;
}
