import type { ReactNode } from "react";
import { useLanguage } from "../context/languageContext";
import type { ShoppingSection } from "../lib/shoppingSections";

export default function ShoppingSections<T>({ items, sectionOf, renderItems, completed = false, compact = true }: {
  items: T[];
  sectionOf: (item: T) => ShoppingSection;
  renderItems: (items: T[], section: ShoppingSection) => ReactNode;
  completed?: boolean;
  compact?: boolean;
}) {
  const { t } = useLanguage();
  const buy = items.filter(item => sectionOf(item) === "buy");
  const review = items.filter(item => sectionOf(item) === "review");
  const home = items.filter(item => sectionOf(item) === "home");
  const basket = items.filter(item => sectionOf(item) === "basket");
  return <div className="space-y-6">
    <section aria-label={t(completed ? "Purchased" : "To buy")}>
      <h3 className="mb-2 text-base font-bold">{t(completed ? "Purchased" : "To buy")} <span className="text-sm font-normal text-primary/60">({buy.length})</span></h3>
      {buy.length ? renderItems(buy, "buy") : <p className="text-sm text-primary/65">{t(completed ? "No purchases recorded." : "No confirmed items to buy.")}</p>}
    </section>
    {review.length > 0 && (compact && !completed ? <details className="border-y border-primary/10">
      <summary className="min-h-12 cursor-pointer py-3 text-sm font-semibold">{t("Check at home")} ({review.length})</summary>
      <section aria-label={t("Check at home")} className="pb-3">
        <p className="mb-3 text-sm text-primary/65">{t("Check stock and units before deciding how much to buy.")}</p>
        {renderItems(review, "review")}
      </section>
    </details> : <section aria-label={t(completed ? "Not purchased" : "Check at home")}>
      <h3 className="mb-2 text-base font-bold">{t(completed ? "Not purchased" : "Check at home")} <span className="text-sm font-normal text-primary/60">({review.length})</span></h3>
      {!completed && <p className="mb-3 text-sm text-primary/65">{t("Check stock and units before deciding how much to buy.")}</p>}
      {renderItems(review, "review")}
    </section>)}
    {home.length > 0 && <details className="border-t border-primary/10 pt-2">
      <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">{t("At home")} ({home.length})</summary>
      <section aria-label={t("At home")}>{renderItems(home, "home")}</section>
    </details>}
    {!completed && basket.length > 0 && <details className="border-t border-primary/10 pt-2">
      <summary className="min-h-12 cursor-pointer py-3 font-semibold">{t("In basket")} ({basket.length})</summary>
      <section aria-label={t("In basket")}>{renderItems(basket, "basket")}</section>
    </details>}
  </div>;
}
