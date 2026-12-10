import { useId, useState } from 'react';
import { useLanguage } from '../context/languageContext';
import { distinctOfferVariants, diverseOfferGroups, offerCategories, offerCategory, offerGroups, offerSearchText, promotionOffers, type OfferCategory } from '../lib/offerSelection';
import type { PlanStore } from '../lib/mealPlans';
import type { CatalogOffer } from '../lib/planPricing';
import OfferTerms from './OfferTerms';
import PlannerDisclosure from './PlannerDisclosure';

const categoryLabels: Record<OfferCategory, string> = {
  MEAT_FISH: 'Meat and fish', VEGETABLES: 'Vegetables', DAIRY: 'Dairy and eggs',
  DRY: 'Pantry and bread', FRUIT: 'Fruit', OTHER: 'Other products',
};

export default function OfferPicker({ offers, stores, loyaltyStores, selected, confirmed, onSelected, onConfirmed, onLoyaltyChange, compact = false }: {
  offers: CatalogOffer[]; stores: PlanStore[]; loyaltyStores: PlanStore[]; selected: string[]; confirmed: string[];
  onSelected: (ids: string[]) => void; onConfirmed: (ids: string[]) => void; onLoyaltyChange?: (stores: PlanStore[]) => void; compact?: boolean;
}) {
  const { t, locale } = useLanguage();
  const [showAll, setShowAll] = useState(false);
  const [category, setCategory] = useState<OfferCategory | 'ALL'>('ALL');
  const [search, setSearch] = useState('');
  const filterId = useId();
  const groups = diverseOfferGroups(offerGroups(promotionOffers(offers)));
  const query = offerSearchText(search);
  const filtering = category !== 'ALL' || query.length > 0;
  const matching = groups.filter(variants => (category === 'ALL' || offerCategory(variants[0]) === category)
    && variants.some(offer => offerSearchText(offer.details.productName).includes(query)));
  const limit = compact ? 4 : 12;
  const visible = matching.filter((variants,index)=>filtering || showAll || index<limit || variants.some(o=>selected.includes(o.id)));
  const money=(value:number)=>new Intl.NumberFormat(locale,{style:'currency',currency:'PLN'}).format(value);
  return <div className="space-y-3">
    {!compact && <p className="text-sm">{t('Choose promotions for your plan.')}</p>}
    {onLoyaltyChange && (!compact || showAll || offers.some(o => o.details.loyaltyRequired)) && <fieldset><legend className={compact ? 'text-sm font-semibold' : 'font-semibold'}>{t('My loyalty cards')}</legend>
      {stores.map(store=><label key={store} className="mr-5 inline-flex min-h-11 items-center gap-2"><input type="checkbox" checked={loyaltyStores.includes(store)} onChange={e=>{
        onLoyaltyChange(e.target.checked?[...loyaltyStores,store]:loyaltyStores.filter(s=>s!==store));
        if(!e.target.checked) {
          const blocked=offers.filter(o=>o.details.store===store&&o.details.loyaltyRequired).map(o=>o.id);
          onSelected(selected.filter(id=>!blocked.includes(id))); onConfirmed(confirmed.filter(id=>!blocked.includes(id)));
        }
      }}/>{store==='LIDL'?'Lidl Plus':'Moja Biedronka'}</label>)}
    </fieldset>}
    {(!compact || showAll) && <div className="grid gap-3 sm:grid-cols-2">
      <div className="min-w-0">
        <label className="text-sm font-semibold" htmlFor={`${filterId}-search`}>{t('Search promotions')}</label>
        <input id={`${filterId}-search`} type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder={t('Product name')}
          className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-primary/20 bg-white px-3 py-2 font-normal" />
      </div>
      <div className="min-w-0">
        <label className="text-sm font-semibold" htmlFor={`${filterId}-category`}>{t('Product category')}</label>
        <select id={`${filterId}-category`} value={category} onChange={event => setCategory(event.target.value as OfferCategory | 'ALL')}
          className="mt-1 min-h-11 w-full min-w-0 rounded-lg border border-primary/20 bg-white px-3 py-2 font-normal">
          <option value="ALL">{t('All categories')} ({groups.length})</option>
          {offerCategories.map(value => <option key={value} value={value}>{t(categoryLabels[value])} ({groups.filter(group => offerCategory(group[0]) === value).length})</option>)}
        </select>
      </div>
    </div>}
    {(!compact || selected.length > 0) && <p className="text-sm font-semibold" role="status">{t('Selected products: {count}',{count:selected.length})}</p>}
    {filtering && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <p role="status">{t('Products found: {count}', { count: matching.length })}</p>
      <button type="button" className="min-h-11 px-2 font-semibold underline" onClick={() => { setCategory('ALL'); setSearch(''); }}>{t('Clear filters')}</button>
    </div>}
    {filtering && matching.length === 0 && <p className="text-sm text-primary/70">{t('No matching promotions. Try another category or name. Offers also depend on your shopping date and dietary preferences.')}</p>}
    <ul className="grid min-w-0 items-start gap-2 sm:grid-cols-2">{visible.map(variants=>{
      const choices = distinctOfferVariants(variants, selected);
      return <li key={variants[0].id} className={`min-w-0 space-y-1.5 rounded-xl border border-primary/15 ${compact ? 'bg-white/90 p-3' : 'p-2'}`}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-1">
        <strong className="min-w-0 break-words pt-0.5 text-sm leading-snug">{variants[0].details.productName}</strong>
        <PlannerDisclosure title={t('Promotion details')} iconOnly className="contents">
          {choices.map(({id,details:d}) => <div key={id} className="space-y-1 text-sm">
            {!d.weighted&&<p>{t('Minimum spend')}: {money(Math.ceil(d.minimumPackages/d.packageMultiple)*d.packageMultiple*(d.packagePrice??(d.bundlePrice! / d.bundleSize!)))}</p>}
            <p>{d.validFrom} – {d.validTo}</p>
            <OfferTerms details={d}/>
            <a className="inline-flex min-h-11 items-center underline" href={d.sourceUrl} target="_blank" rel="noopener noreferrer">{t('Offer source')}</a>
          </div>)}
        </PlannerDisclosure>
      </div>
      {choices.map(offer=>{
        const d=offer.details;
        const coupon=d.couponRequired??d.loyaltyRequired;
        const usable=!d.loyaltyRequired||loyaltyStores.includes(d.store);
        const price=d.packagePrice??(d.bundlePrice! / d.bundleSize!);
        const priceLabel=d.bundlePrice!=null&&d.bundleSize?`${money(d.bundlePrice)} / ${d.bundleSize} × ${t('package')}`:money(price);
        const regularPrice=d.regularPrice!=null&&d.regularPrice>price?d.regularPrice:null;
        const reduction=regularPrice?Math.floor((1-price/regularPrice)*100):null;
        return <div className="border-t border-primary/10 pt-1.5" key={offer.id}>
          <label className="flex min-h-11 items-start gap-2 text-sm font-semibold leading-5"><input className="mt-1" type="checkbox" aria-label={`${t('Use offer')}: ${d.productName} · ${priceLabel}`} checked={selected.includes(offer.id)} disabled={!usable||selected.length>=30&&!selected.includes(offer.id)} onChange={e=>{
            const otherVariants=variants.map(o=>o.id);
            onSelected(e.target.checked?[...selected.filter(id=>!otherVariants.includes(id)),offer.id]:selected.filter(id=>!otherVariants.includes(id)));
            const remaining=confirmed.filter(id=>!otherVariants.includes(id));
            onConfirmed(e.target.checked&&coupon?[...remaining,offer.id]:remaining);
          }}/><span className="min-w-0"><span className="block text-xs font-normal leading-4">{d.store==='LIDL'?'Lidl':'Biedronka'} · {d.packageAmount} {d.unit}</span>
            <span className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5"><span>{priceLabel}</span>{regularPrice!=null&&<s className="text-xs font-normal text-primary/60" aria-label={t('Regular price')}>{money(d.bundleSize ? regularPrice*d.bundleSize : regularPrice)}</s>}{reduction!=null&&reduction>0&&<span className="rounded bg-primary/10 px-1.5 text-[11px] leading-4">−{reduction}%</span>}{coupon&&<span className="rounded bg-amber-100 px-1.5 text-[11px] font-medium leading-4 text-amber-900">{t('Coupon')}</span>}</span>
          </span></label>
        </div>;
      })}
    </li>;})}</ul>
    {!filtering&&groups.length>limit&&<button type="button" className="min-h-11 rounded-lg border border-primary/20 px-4 py-2 font-semibold" aria-expanded={showAll} onClick={()=>setShowAll(v=>!v)}>{t(showAll?'Show recommended products':'Show all products ({count})',{count:groups.length})}</button>}
  </div>;
}
