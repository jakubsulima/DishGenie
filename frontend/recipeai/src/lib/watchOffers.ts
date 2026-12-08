import { getOffers } from "./planPricing";
import type { PlanStore } from "./mealPlans";

type Catalog = Awaited<ReturnType<typeof getOffers>>;

export async function watchOffers(stores: PlanStore[], date: string, update: (catalog: Catalog) => void, signal: AbortSignal, forPlanning = false) {
  const deadline = Date.now() + 190_000;
  while (!signal.aborted) {
    const catalog = await getOffers(stores, date, { signal, forPlanning });
    if (signal.aborted) return;
    update(catalog);
    if (catalog.sourceStatus !== "LIVE_REFRESHING" || Date.now() >= deadline) return catalog;
    await new Promise<void>(resolve => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener("abort", done);
        resolve();
      };
      const timer = setTimeout(done, 2_000);
      signal.addEventListener("abort", done, { once: true });
    });
  }
}
