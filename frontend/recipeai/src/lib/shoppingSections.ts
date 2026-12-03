export type ShoppingSection = "buy" | "review" | "home" | "basket";

/** Uncertain coverage always needs review, including a provisional zero remainder. */
export function shoppingSection(amount: number | null, needsReview: boolean): ShoppingSection {
  if (needsReview || amount === null) return "review";
  return amount > 0 ? "buy" : "home";
}
