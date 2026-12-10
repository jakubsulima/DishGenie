import { shoppingQuantity } from "../lib/shoppingQuantity";
import PlanShoppingIssue from "./PlanShoppingIssue";
import { useEffect, useState } from "react";
import { useLanguage } from "../context/languageContext";
import type { MealPlan, PlanShopping } from "../lib/mealPlans";
import ShoppingSections from "./ShoppingSections";
import { shoppingSection } from "../lib/shoppingSections";
export default function PlanShoppingGroups({ plan, disabled, onCheck, onOpenMeal, shopping: preview, readOnly = false }: { plan: MealPlan; disabled: boolean; onCheck?: (key: string, checked: boolean) => void; onOpenMeal?: (slotId: string) => void; shopping?: PlanShopping | null; readOnly?: boolean }) {
  const { t, locale } = useLanguage(); const shopping = preview ?? plan.plan.shopping;
  const quote = shopping?.quote;
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    setExpired(false);
    if (!quote) return;
    const timer = window.setTimeout(() => setExpired(true), Math.max(0, Date.parse(quote.expiresAt) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [quote]);
  if (!shopping) return null;
  const basket = quote?.baskets.find(b => b.option === shopping.basketOption);
  const stale = expired || !quote || Date.parse(quote.expiresAt) <= Date.now();
  return <div className="mt-5 space-y-5">
    {shopping.basketOption && stale && <p role="status" className="text-amber-900">{t("Refresh prices before shopping. Your checklist is preserved.")}</p>}
    <ShoppingSections compact items={shopping.items} sectionOf={item => !readOnly && shopping.checkedKeys.includes(item.key) ? "basket" : shoppingSection(item.amount, item.needsReview)} renderItems={(sectionItems, section) => {
    const groups = new Map<string, typeof shopping.items>();
    for (const item of sectionItems) {
    const priced = basket?.items.find(i => i.key === item.key);
    const store = priced?.manualPrice?.store ?? priced?.offer?.details.store ?? (shopping.basketOption === "COMBINED" ? "Choose store" : shopping.basketOption ?? (plan.plan.settings.stores.length === 1 ? plan.plan.settings.stores[0] : "Shopping"));
    const category = priced?.offer?.details.category ?? "OTHER";
    const key = `${store}|${category}`;
    groups.set(key, [...groups.get(key) ?? [], item]);
    }
    return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([group, items]) => <section key={group}>
      {section === "buy" && <h4 className="mt-3 text-xs font-medium text-primary/60">{group.split("|").map(part => t(({ LIDL: "Lidl", BIEDRONKA: "Biedronka", VEGETABLES: "Vegetables", FRUIT: "Fruit", MEAT_FISH: "Meat and fish", DAIRY: "Dairy", DRY: "Dry goods", OTHER: "Other items" } as Record<string, string>)[part] ?? part)).join(" · ")}</h4>}
      <ul className="divide-y divide-primary/10">{items.map(item => {
        const priced = basket?.items.find(i => i.key === item.key);
        return <li key={item.key} className="flex items-start gap-3 py-3">
          {!readOnly && onCheck && section !== "home" && <input className="mt-1 h-5 w-5 shrink-0" type="checkbox" aria-label={item.name} checked={shopping.checkedKeys.includes(item.key)} disabled={disabled} onChange={e => onCheck(item.key, e.target.checked)} />}
          <div className="min-w-0 break-words"><span className="font-semibold">{item.name}</span> · {section === "review" ? t("Check quantity") : shoppingQuantity(section === "home" ? item.usedFromFridge : item.amount, item.unit, locale)}
            <details className="mt-1"><summary className="min-h-11 cursor-pointer py-2 text-sm text-primary/60">{t("Product details")}</summary>
            <p className="text-sm">{t("To buy")}: {item.amount ?? t("Unknown")} {item.unit}</p>
            {item.usedFromFridge > 0 && <p className="text-sm">{t("From fridge")}: {item.usedFromFridge} {item.unit}</p>}
            {priced?.offer && <><p className="text-sm">{t("Buy")}: {priced.purchasedAmount} {item.unit} · {t("Left after these meals")}: {priced.leftoverAmount} {item.unit}</p><p className="text-sm">{priced.offer.details.conditions}</p><p className="text-sm">{priced.offer.details.validFrom} – {priced.offer.details.validTo}</p><a className="text-sm underline" href={priced.offer.details.sourceUrl} target="_blank" rel="noopener noreferrer">{t("Offer source")}</a></>}
            {priced?.manualPrice && <><p className="text-sm">{t("Your price, private to this plan")}</p><p className="text-sm">{t("Buy")}: {priced.purchasedAmount} {item.unit} · {t("Left after these meals")}: {priced.leftoverAmount} {item.unit}</p></>}
            {!readOnly && section !== "home" && <PlanShoppingIssue onOpenMeal={onOpenMeal} plan={plan} itemKey={item.key} slotId={item.slotIds[0]} disabled={disabled} />}
            </details>
          </div>
        </li>;
      })}</ul>
    </section>);
    }} />
  </div>;
}
