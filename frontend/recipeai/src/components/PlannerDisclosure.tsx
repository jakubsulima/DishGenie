import { useId, useState, type ReactNode } from "react";

/** A disclosure keeps its contents mounted, including unfinished price forms. */
export default function PlannerDisclosure({ title, children, defaultOpen = false, onOpen, className = "", iconOnly = false }: {
  title: string; children: ReactNode; defaultOpen?: boolean; onOpen?: () => void; className?: string; iconOnly?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const contentId = useId();
  return <div className={className}>
    <button type="button" aria-expanded={open} aria-controls={contentId} aria-label={iconOnly ? title : undefined} title={iconOnly ? title : undefined}
      className={iconOnly
        ? "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-primary/60 hover:bg-primary/5 aria-expanded:bg-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2"
        : "flex min-h-12 w-full items-center justify-between gap-3 rounded-lg px-2 py-3 text-left text-sm font-semibold hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-offset-2"}
      onClick={() => { if (!open) onOpen?.(); setOpen(current => !current); }}>
      {iconOnly ? <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" className="h-4 w-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v6M12 7.5v.01" />
      </svg> : <><span className="min-w-0">{title}</span>
      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={`h-5 w-5 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`}>
        <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg></>}
    </button>
    <div id={contentId} hidden={!open} className={iconOnly ? "col-span-full space-y-1 pt-2" : undefined}>{children}</div>
  </div>;
}
