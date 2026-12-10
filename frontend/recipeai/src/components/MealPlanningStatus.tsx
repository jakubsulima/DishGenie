import { useLanguage } from "../context/languageContext";
import type { GenerationProgress } from "../lib/mealPlans";

export default function MealPlanningStatus({ job, planned, remaining, singleMealRunning = false, allowResume = true, failure = "", busy, onResume, onStop }: {
  job?: GenerationProgress | null; planned: number; remaining: number; singleMealRunning?: boolean;
  busy: boolean; allowResume?: boolean; onResume: () => void; onStop: () => void;
  failure?: string;
}) {
  const { t } = useLanguage();
  const running = job?.status === "QUEUED" || job?.status === "RUNNING";
  const active = running || singleMealRunning;
  const paused = job?.status === "FAILED" || job?.status === "CANCELLED" || Boolean(failure);
  const limited = paused && job?.error === "AI_LIMIT_REACHED";
  if (!active && !failure && (remaining === 0 || !allowResume)) return null;
  const title = running ? job.status === "QUEUED" ? t("Starting your meal plan…")
    : t("Planning meals: {completed}/{total}", { completed: job.completed, total: job.total })
    : singleMealRunning ? t("Planning a meal…") : paused ? t("Meal planning paused") : null;
  const message = failure || (limited ? t("Recipe limit reached. Try again later.")
    : paused && job?.error === "PRICE_COVERAGE_UNAVAILABLE" ? t("Check stores and shopping date before trying again.")
    : paused ? t("Your saved meals are kept. Continue with missing meals when you are ready.")
    : active ? t("You can browse ready meals. Progress is saved automatically.") : null);
  if (!active && !failure && !limited && job?.error !== "PRICE_COVERAGE_UNAVAILABLE") return <section aria-label={t("Meal planning")} className="mb-3 flex flex-wrap items-center justify-between gap-x-3 rounded-xl bg-secondary px-3 py-1">
    <p role={job?.status === "FAILED" ? "alert" : "status"} className="text-sm text-primary/70">{paused ? t("Meal planning paused") : t("{planned} of {total} meals", { planned, total: planned + remaining })}</p>
    <button type="button" className="min-h-11 text-sm font-semibold underline disabled:opacity-40" disabled={busy} onClick={onResume}>{t(planned ? "Complete the week" : "Plan the week")}</button>
  </section>;
  return <section aria-label={t("Meal planning")} className="mb-4 rounded-xl bg-secondary p-4">
    {title && <p role={job?.status === "FAILED" && !failure ? "alert" : "status"} className="font-semibold">{title}</p>}
    {running && <progress aria-label={t("Meal planning progress")} max={Math.max(1, job.total)} value={Math.min(job.completed, Math.max(1, job.total))} className="mt-3 h-2 w-full accent-primary" />}
    {message && <p role={failure ? "alert" : undefined} className="mt-2 text-sm leading-relaxed text-primary/70">{message}</p>}
    {running ? <button type="button" className="mt-2 min-h-11 text-sm font-semibold underline disabled:opacity-40" disabled={busy} onClick={onStop}>{t("Stop after this meal")}</button>
      : !active && allowResume && remaining > 0 && <button type="button" className="mt-2 min-h-11 rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-white disabled:opacity-40" disabled={busy} onClick={onResume}>{t(planned ? "Complete the week" : "Plan the week")}</button>}
  </section>;
}
