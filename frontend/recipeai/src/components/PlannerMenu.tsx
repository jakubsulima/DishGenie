import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";
import PlannerDialog from "./PlannerDialog";

// Ordinary disclosure buttons support touch, Enter/Space, Tab and Escape.
export default function PlannerMenu({ label, children, disabled = false, modal = false }: {
  label: string; children: ReactNode; disabled?: boolean; modal?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  useEffect(() => {
    if (!open || modal) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open, modal]);
  const closeAfterAction = (event: MouseEvent<HTMLDivElement>) => {
    const button = event.target instanceof Element ? event.target.closest("button") : null;
    if (button && !button.disabled && !button.hasAttribute("data-keep-open") && !button.hasAttribute("aria-expanded")) {
      // The next dialog restores focus to the stable menu trigger.
      trigger.current?.focus({ preventScroll: true });
      setOpen(false);
    }
  };
  return <div ref={ref} className="relative shrink-0" onKeyDown={event => {
    if (event.key === "Escape" && open) {
      event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus();
    }
  }} onBlur={event => {
    if (!modal && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button ref={trigger} type="button" aria-label={label} aria-expanded={open} aria-controls={id} aria-haspopup={modal ? "dialog" : undefined} disabled={disabled} onClick={() => setOpen(current => !current)}
      className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-primary/15 text-xl hover:bg-primary/5 disabled:opacity-40">⋯</button>
    {modal ? <PlannerDialog sheet id={id} open={open} title={label} onClose={() => setOpen(false)}>
      <div onClick={closeAfterAction}>{children}</div>
    </PlannerDialog> : <div id={id} hidden={!open} className="absolute right-0 z-40 mt-1 w-64 max-w-[calc(100vw-2rem)] rounded-lg border border-primary/15 bg-white p-2 shadow-lg"
      onClick={closeAfterAction}>{children}</div>}
  </div>;
}
