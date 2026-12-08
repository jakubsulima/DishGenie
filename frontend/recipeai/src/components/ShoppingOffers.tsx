import PlannerDisclosure from './PlannerDisclosure';
import OfferPicker from './OfferPicker';
import { offerGroups, promotionOffers, type OfferSelectionDraft } from '../lib/offerSelection';
import { useUser } from '../context/context';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { refreshStorePrices, type CatalogOffer, type LeafletImportSummary } from '../lib/planPricing';
import { watchOffers } from '../lib/watchOffers';
import { localDateInput } from '../lib/mealPlans';
import { useLanguage } from '../context/languageContext';
import { useOffersAccess } from '../context/offersAccessContext';

export default function ShoppingOffers({ planId }: { planId?: string | null }) {
  const { locale, t } = useLanguage();
  const available = useOffersAccess();
  const { user } = useUser();
  const [shoppingDate,setShoppingDate] = useState(localDateInput);
  const [selected,setSelected] = useState<string[]>([]);
  const [confirmed,setConfirmed] = useState<string[]>([]);
  const [loyaltyStores,setLoyaltyStores] = useState<import("../lib/mealPlans").PlanStore[]>([]);
  const pl = locale === 'pl';
  const [busy, setBusy] = useState(false);
  const [offers, setOffers] = useState<CatalogOffer[] | null>(null);
  const [summary, setSummary] = useState<LeafletImportSummary | null>(null);
  const [sourceStatus, setSourceStatus] = useState('');
  const activeRequest = useRef<AbortController | null>(null);
  useEffect(() => () => activeRequest.current?.abort(), []);
  const productCount = offerGroups(offers ?? []).length;
  const expired = sourceStatus === 'LIVE_LEAFLET_EXPIRED';
  const automatic = sourceStatus === 'LIVE_LEAFLET_AUTOMATIC' || sourceStatus === 'LIVE_LEAFLET_NO_SUPPORTED_PRICES';
  const reviewRequired = sourceStatus === 'LIVE_LEAFLET_REVIEW_REQUIRED';
  const refreshing = sourceStatus === 'LIVE_REFRESHING';
  const partial = sourceStatus === 'LIVE_LEAFLET_PARTIAL';
  const failed = sourceStatus === 'LIVE_LEAFLET_FETCH_FAILED' || sourceStatus === 'LIVE_FETCH_INCOMPLETE' || sourceStatus === 'LOAD_FAILED';
  const showEmptyCatalog = !failed && !reviewRequired && !expired && !refreshing && !partial;
  async function load() {
    activeRequest.current?.abort();
    const request = new AbortController();
    activeRequest.current = request;
    setBusy(true);
    setSourceStatus('');
    try {
      await refreshStorePrices().catch(() => undefined);
      await watchOffers(['LIDL'], shoppingDate, result => {
        setSummary(result.importSummary ?? null);
        setSourceStatus(result.sourceStatus);
        const promotions = promotionOffers(result.offers);
        setOffers(promotions);
        if (result.sourceStatus !== 'LIVE_REFRESHING') {
          const currentIds = new Set(promotions.map(offer => offer.id));
          setSelected(ids => ids.filter(id => currentIds.has(id)));
          setConfirmed(ids => ids.filter(id => currentIds.has(id)));
        }
      }, request.signal);
    } catch { if (!request.signal.aborted) setSourceStatus('LOAD_FAILED'); }
    finally { if (!request.signal.aborted) setBusy(false); }
  }
  const selection:OfferSelectionDraft={userId:user?.id ?? -1,shoppingDate,stores:['LIDL'],selectedOffers:selected,confirmedCouponOffers:confirmed,loyaltyStores};
  if (!available) return null;
  return <PlannerDisclosure title={t("Promotions")} className="mt-5 border-t border-primary/15 pt-3"><section className="space-y-3">
    <label className="block max-w-xs font-semibold">{t('Shopping date')}<input type="date" className="mt-1 min-h-11 w-full rounded-lg border border-primary/20 p-3" required min={localDateInput()} max={localDateInput(7)} value={shoppingDate} disabled={busy} onChange={e=>{setShoppingDate(e.target.value);setOffers(null);setSummary(null);setSourceStatus('');setSelected([]);setConfirmed([]);}}/></label>
    <div className="flex flex-wrap items-center gap-4">
      <button type="button" disabled={busy || !shoppingDate || shoppingDate<localDateInput() || shoppingDate>localDateInput(7)} onClick={() => void load()} className="min-h-11 rounded-lg bg-primary px-4 py-2 font-semibold text-white disabled:opacity-40">{busy ? (pl ? 'Pobieranie promocji…' : 'Loading offers…') : (pl ? 'Pobierz promocje' : 'Load offers')}</button>
      <a className="underline" href="https://www.lidl.pl/c/nasze-gazetki/s10008614" target="_blank" rel="noopener noreferrer">{pl ? 'Zobacz pełne gazetki Lidla' : 'View Lidl’s full leaflets'}</a>
    </div>
    {expired && <p role="status">{pl ? 'Zapisana gazetka wygasła.' : 'The saved leaflet has expired.'}</p>}
    {refreshing && <p role="status">{t('Lidl is refreshing in the background. Saved offers are available.')}</p>}
    {partial && <p role="status">{t('Lidl leaflet import is incomplete. Saved offers are available while it retries.')}</p>}
    {reviewRequired && <p role="alert">{pl ? 'Gazetka zmieniła się i wymaga sprawdzenia. Pokazujemy dostępne zapisane ceny.' : 'The leaflet changed and needs review. Available saved prices are shown.'}</p>}
    {failed && <p role="alert">{pl ? 'Nie udało się pobrać promocji. Spróbuj ponownie.' : 'Could not load offers. Try again.'}{offers?.length ? (pl ? ' Pokazujemy dostępne zapisane promocje.' : ' Showing previously saved offers.') : ''}</p>}
    {offers && <>
      {offers.length ? <p role="status">{pl ? `Dostępne produkty z obsługiwaną ceną: ${productCount}. Wybierz w tygodniu dni i posiłki.` : `${productCount} products with supported prices available. Choose days and meals in your week.`}</p>
        : showEmptyCatalog && <p role="status">{pl ? 'Brak aktualnych promocji. Nadal możesz zaplanować posiłki.' : 'No current offers. You can still plan meals.'}</p>}
      {summary && !expired ? <div className="space-y-2 rounded-lg bg-primary/5 p-3 text-sm">
        <p>Lidl · {summary.title}</p>
        {automatic && <p>{pl ? 'Wyświetlamy promocje z jednoznaczną ceną, okresem ważności i warunkami.' : 'Offers with clear prices, dates and terms are shown.'}</p>}
        <a className="underline" href={summary.sourceUrl} target="_blank" rel="noopener noreferrer">{pl ? 'Otwórz gazetkę źródłową' : 'Open source leaflet'}</a>
      </div> : offers.length > 0 && <p className="text-sm text-primary/70">{pl ? 'To część oferty Lidla, nie pełna gazetka. Część produktów i warunków promocji nie jest jeszcze obsługiwana.' : 'This is part of Lidl’s offers, not the full leaflet. Some products and promotional conditions are not supported yet.'}</p>}
      <Link className="inline-block py-2 font-semibold underline" to={planId ? `/MealPlanner?plan=${encodeURIComponent(planId)}` : "/MealPlanner"}>{pl ? 'Mój tydzień' : 'My week'}</Link>
      {offers.length>0 && <>
        <h3 className="font-bold">{t('Recommended promotions')}</h3>
        <OfferPicker offers={offers} stores={['LIDL']} loyaltyStores={loyaltyStores} selected={selected} confirmed={confirmed} onSelected={setSelected} onConfirmed={setConfirmed} onLoyaltyChange={setLoyaltyStores}/>
        {selected.length>0 && user && <Link className="inline-flex min-h-11 items-center rounded-lg bg-primary px-5 py-3 font-semibold text-white" to="/MealPlanner?new=1" state={{offerSelection:selection}}>{t('New plan from selected promotions')}</Link>}
      </>}
    </>}
  </section></PlannerDisclosure>;
}
