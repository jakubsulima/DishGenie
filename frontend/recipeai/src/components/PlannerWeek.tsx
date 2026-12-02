import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useLanguage } from "../context/languageContext";
import { localDateInput, type PlanSlot } from "../lib/mealPlans";

/** Retain every day's mounted editors while showing only the selected day. */
export default function PlannerWeek({ planId, slots, visible, renderSlot, focusSlotId, compact = false }: {
  planId: string;
  slots: PlanSlot[];
  visible: boolean;
  focusSlotId?: string;
  compact?: boolean;
  renderSlot: (slot: PlanSlot) => ReactNode;
}) {
  const { t, locale } = useLanguage();
  const dates = [...new Set(slots.map(slot => slot.date))].sort();
  const focusDate = slots.find(slot => slot.id === focusSlotId)?.date;
  const today = localDateInput();
  const [selected, setSelected] = useState(() => focusDate ?? (dates.includes(today) ? today : dates[0]));
  const currentDate = dates.includes(selected) ? selected : dates[0];
  const sections = useRef(new Map<string, HTMLElement>());
  const lastPosition = useRef<number | null>(null);
  const focusedLink = useRef<string | null>(null);
  const pendingDay = useRef<string | null>(null);
  const dateLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(locale, {
    weekday: "long", day: "numeric", month: "long",
  });

  useLayoutEffect(() => {
    if (!visible) return;
    if (lastPosition.current !== null && window.scrollY !== lastPosition.current) window.scrollTo({ top: lastPosition.current, behavior: "instant" });
    const remember = () => { lastPosition.current = window.scrollY; };
    window.addEventListener("scroll", remember, { passive: true });
    return () => window.removeEventListener("scroll", remember);
  }, [visible]);

  useLayoutEffect(() => {
    if (!focusSlotId) { focusedLink.current = null; return; }
    const link = `${planId}:${focusSlotId}`;
    if (!visible || !focusDate || focusedLink.current === link) return;
    if (currentDate !== focusDate) { setSelected(focusDate); return; }
    const meal = document.getElementById(`meal-slot-${focusSlotId}`);
    if (!meal) return;
    meal.scrollIntoView({ block: "center", behavior: "instant" });
    meal.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    lastPosition.current = window.scrollY;
    focusedLink.current = link;
  }, [focusSlotId, focusDate, visible, planId, currentDate]);

  useLayoutEffect(() => {
    if (!visible || pendingDay.current !== currentDate) return;
    const section = sections.current.get(currentDate);
    section?.scrollIntoView({ block: "start", behavior: "instant" });
    section?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    pendingDay.current = null;
    lastPosition.current = window.scrollY;
  });

  const goToDay = (date: string) => {
    pendingDay.current = date;
    setSelected(date);
    // Clicking the already selected day should focus it too.
    if (date === currentDate) {
      const section = sections.current.get(date);
      section?.scrollIntoView({ block: "start", behavior: "instant" });
      section?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
      pendingDay.current = null;
      lastPosition.current = window.scrollY;
    }
  };

  const showNavigation = !compact || dates.length > 1;
  const selectedStyle = compact ? "bg-accent text-primary" : "bg-primary text-white";
  return <div className={`planner-week min-w-0 ${compact ? 'planner-week-compact' : ''}`}>
    {showNavigation && <nav aria-label={t("Days of the plan")} className="planner-day-navigation">
      {!compact && <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-primary/60">{t("Choose a day")}</p>
        {dates.includes(today) && <button type="button" onClick={() => goToDay(today)} className="min-h-11 px-2 text-sm font-semibold hover:underline">{t("Today")}</button>}
      </div>}
      <div className="grid gap-1 pb-3 pt-1" style={{ gridTemplateColumns: `repeat(${Math.max(1, dates.length)}, minmax(0, 1fr))` }}>
        {dates.map(date => {
          const day = new Date(`${date}T12:00:00`);
          return <button key={date} type="button" aria-label={dateLabel(date)} aria-current={currentDate === date ? "date" : undefined}
            aria-controls={`planner-day-${planId}-${date}`} onClick={() => goToDay(date)}
            className={`flex ${compact ? 'min-h-12' : 'min-h-16'} min-w-0 flex-col items-center justify-center rounded-xl px-0.5 py-2 transition-colors ${currentDate === date
              ? selectedStyle
              : "text-primary/60 hover:bg-primary/5"}`}>
            <span className="text-[11px] capitalize">{day.toLocaleDateString(locale, { weekday: "short" })}</span>
            <span className={`${compact ? 'leading-5' : 'mt-1'} text-base font-semibold ${date === today && currentDate !== date ? "underline underline-offset-4" : ""}`}>{day.getDate()}</span>
          </button>;
        })}
      </div>
    </nav>}
    <div className={showNavigation ? "pt-5" : ""}>{dates.map(date => <section key={date} id={`planner-day-${planId}-${date}`} hidden={date !== currentDate}
      ref={node => { if (node) sections.current.set(date, node); else sections.current.delete(date); }}
      aria-labelledby={`planner-day-heading-${planId}-${date}`} className="planner-day-section">
      <h2 id={`planner-day-heading-${planId}-${date}`} tabIndex={-1} className="flex items-center gap-2 text-lg font-bold first-letter:uppercase focus:outline-none">
        <span className="first-letter:uppercase">{dateLabel(date)}</span>
        {date === today && <span className="rounded-md bg-secondary px-2 py-1 text-xs font-semibold">{t("Today")}</span>}
      </h2>
      {slots.filter(slot => slot.date === date).map(renderSlot)}
    </section>)}</div>
  </div>;
}
