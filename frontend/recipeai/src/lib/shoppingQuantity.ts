export function shoppingQuantity(amount: number | string | null, unit: string | null, locale: string): string {
  if (amount === null || amount === '' || !Number.isFinite(Number(amount))) return '';
  const quantity = Number(amount);
  let shown = quantity, shownUnit = unit ?? '';
  if (unit === 'g' && quantity >= 1000) { shown = quantity / 1000; shownUnit = 'kg'; }
  if (unit === 'ml' && quantity >= 1000) { shown = quantity / 1000; shownUnit = 'l'; }
  if (unit === 'pcs' && locale === 'pl') shownUnit = 'szt.';
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(shown)} ${shownUnit}`.trim();
}
