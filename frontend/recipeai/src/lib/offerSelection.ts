import type { PlanStore } from './mealPlans';
import type { CatalogOffer } from './planPricing';

/** Explicit navigation input; never read as a default for unrelated new plans. */
export interface OfferSelectionDraft {
  userId: number;
  stores: PlanStore[];
  shoppingDate: string;
  selectedOffers: string[];
  confirmedCouponOffers: string[];
  loyaltyStores: PlanStore[];
}
function offerProductKey(offer: CatalogOffer) {
  return `${offer.details.store}|${offer.ingredientKey ?? offer.details.ingredientId ?? `${offer.details.sourceUrl}|${offer.details.productName}|${offer.details.packageAmount}|${offer.details.unit}`}`;
}
export function offerGroups(offers: CatalogOffer[]) {
  const groups = new Map<string, CatalogOffer[]>();
  for (const offer of offers) {
    const key = offerProductKey(offer);
    groups.set(key, [...(groups.get(key) ?? []), offer]);
  }
  return [...groups.values()];
}

/** Source copies share one choice; retain its selected id for planning and coupon consent. */
export function distinctOfferVariants(variants: CatalogOffer[], selected: readonly string[]) {
  const choices = new Map<string, CatalogOffer>();
  const selectedIds = new Set(selected);
  for (const offer of variants) {
    const d = offer.details;
    const conditions = d.conditions.replace(/^Gazetka Lidla,\s*str\.\s*\d+\.\s*/i, '').replace(/\s+/g, ' ').trim();
    const key = JSON.stringify([d.store, d.productName.normalize('NFC').replace(/\s+/g, ' ').trim(),
      d.packageAmount, d.unit, d.packagePrice, d.bundlePrice ?? null, d.bundleSize ?? null, d.weighted ?? false,
      d.minimumPackages, d.packageMultiple, d.maximumPackages, d.maximumAmount ?? null,
      d.loyaltyRequired, d.couponRequired ?? d.loyaltyRequired, d.validFrom, d.validTo, conditions]);
    const previous = choices.get(key);
    if (!previous || selectedIds.has(offer.id) && !selectedIds.has(previous.id)) choices.set(key, offer);
  }
  return [...choices.values()];
}

/** Keep reference prices beside promotions, never as separate product choices. */
export function promotionOffers(offers: CatalogOffer[]) {
  return offerGroups(offers).flatMap(variants => variants.filter(offer => {
    const d = offer.details;
    if (/Cena poza promocją podana przez sklep\.|^Cena regularna\.?$/i.test(d.conditions.trim())) return false;
    const price = d.packagePrice ?? (d.bundlePrice! / d.bundleSize!);
    return !variants.some(other => other.id !== offer.id
      && other.details.productName === d.productName
      && other.details.packageAmount === d.packageAmount && other.details.unit === d.unit
      && other.details.regularPrice === price
      && (other.details.packagePrice ?? (other.details.bundlePrice! / other.details.bundleSize!)) < price);
  }));
}

export const offerCategories = ['MEAT_FISH', 'VEGETABLES', 'DAIRY', 'DRY', 'FRUIT', 'OTHER'] as const;
export type OfferCategory = typeof offerCategories[number];

export function offerCategory(offer: CatalogOffer): OfferCategory {
  return offerCategories.find(category => category === offer.details.category) ?? 'OTHER';
}

/** Keep the store's ranking within each category, while offering ingredients for varied meals. */
export function diverseOfferGroups(groups: CatalogOffer[][]) {
  const categories = offerCategories.map(category => groups.filter(group => offerCategory(group[0]) === category));
  const result: CatalogOffer[][] = [];
  for (let index = 0; result.length < groups.length; index++) {
    for (const category of categories) {
      if (category[index]) result.push(category[index]);
    }
  }
  return result;
}

export function offerSearchText(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').toLocaleLowerCase().trim();
}
