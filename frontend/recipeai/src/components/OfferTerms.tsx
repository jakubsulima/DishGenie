import { useLanguage } from '../context/languageContext';
import type { StoreOfferDetails } from '../lib/planPricing';

export default function OfferTerms({ details: d }: { details: StoreOfferDetails }) {
  const { t } = useLanguage();
  return <div className="space-y-1 text-sm">
    {d.conditions && <p>{d.conditions}</p>}
    {d.loyaltyRequired && <p>{t('Loyalty card required')}</p>}
    {(d.couponRequired ?? d.loyaltyRequired) && <p>{t('Specific coupon required')}</p>}
    {!d.weighted && <p>{t('Minimum packages: {count}', { count: d.minimumPackages })}{d.packageMultiple > 1 && ` · ${t('Package multiple: {count}', { count: d.packageMultiple })}`}{d.maximumPackages != null && ` · ${t('Maximum packages: {count}', { count: d.maximumPackages })}`}</p>}
    {d.maximumAmount != null && <p>{t('Maximum amount')}: {d.maximumAmount} {d.unit}</p>}
  </div>;
}
