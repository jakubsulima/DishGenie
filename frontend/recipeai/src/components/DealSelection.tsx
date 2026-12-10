import OfferPicker from "./OfferPicker";
import { useEffect, useState } from "react";
import { useLanguage } from "../context/languageContext";
import type { CatalogOffer } from "../lib/planPricing";
import { watchOffers } from "../lib/watchOffers";
import type { PlanStore } from "../lib/mealPlans";
import { promotionOffers } from "../lib/offerSelection";
export default function DealSelection({ stores, shoppingDate, loyaltyStores, selected, confirmed, onSelected, onConfirmed, onLoyaltyChange }: {
  stores: PlanStore[]; shoppingDate: string; loyaltyStores: PlanStore[]; selected: string[]; confirmed: string[];
  onLoyaltyChange?: (stores: PlanStore[]) => void;
  onSelected: (ids: string[]) => void; onConfirmed: (ids: string[]) => void;
}) {
  const { t } = useLanguage();
  const [offers, setOffers] = useState<CatalogOffer[]>([]);
  const [status, setStatus] = useState("Loading offers...");
  const storeKey = stores.join(",");
  useEffect(() => {
    const request = new AbortController();
    setOffers([]); setStatus("Loading offers...");
    if (!storeKey || !shoppingDate) { setStatus("Choose stores and a shopping date."); return; }
    void watchOffers(storeKey.split(",") as PlanStore[], shoppingDate, result => {
      const promotions = promotionOffers(result.offers);
      setOffers(promotions);
      setStatus(result.sourceStatus === "LIVE_REFRESHING" ? "Lidl is refreshing in the background. Saved offers are available."
        : promotions.length ? "" : "No current verified offers. You can still plan your week.");
    }, request.signal).catch(() => { if (!request.signal.aborted) setStatus("Offers unavailable. You can still plan your week."); });
    return () => request.abort();
  }, [storeKey, shoppingDate]);
  return <details open className="rounded-2xl border border-primary/15 p-4">
    <summary className="min-h-11 cursor-pointer py-2 font-semibold">{t("Offers for this week (optional)")}</summary>
    {status && <p role="status" className="mt-3">{t(status)}</p>}
    <OfferPicker offers={offers} stores={stores} loyaltyStores={loyaltyStores} selected={selected} confirmed={confirmed} onSelected={onSelected} onConfirmed={onConfirmed} onLoyaltyChange={onLoyaltyChange}/>
  </details>;
}
