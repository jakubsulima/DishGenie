import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import OfferImportAdmin from '../src/components/OfferImportAdmin';
import { apiClient } from '../src/lib/hooks';
import ShoppingOffers from '../src/components/ShoppingOffers';
import { LanguageProvider } from '../src/context/languageContext';
import { getOffers, refreshStorePrices } from '../src/lib/planPricing';
import type { CatalogOffer } from '../src/lib/planPricing';
vi.mock('../src/lib/hooks', () => ({ apiClient: vi.fn().mockResolvedValue([]) }));
vi.mock('../src/lib/planPricing', () => ({ getOffers: vi.fn().mockResolvedValue({offers:[]}), refreshStorePrices: vi.fn().mockResolvedValue({}) }));
beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); });
const openPromotions = () => fireEvent.click(screen.getByRole('button', {name:'Promocje'}));
test('one load action and empty offers still permit planning', async () => {
 render(<LanguageProvider initialLocale="pl"><MemoryRouter><ShoppingOffers /></MemoryRouter></LanguageProvider>);
 expect(screen.getAllByRole('button')).toHaveLength(1);
 expect(screen.getByRole('button',{name:'Promocje'})).toHaveAttribute('aria-expanded','false');
 expect(screen.queryByRole('button',{name:'Pobierz promocje'})).not.toBeInTheDocument();
 expect(refreshStorePrices).not.toHaveBeenCalled();
 openPromotions();
 fireEvent.click(screen.getByRole('button', {name:'Pobierz promocje'}));
 expect(await screen.findByText('Brak aktualnych promocji. Nadal możesz zaplanować posiłki.')).toBeVisible();
 expect(refreshStorePrices).toHaveBeenCalledTimes(1);
 expect(getOffers).toHaveBeenCalledTimes(1);
 expect(screen.getByRole('link',{name:'Mój tydzień'})).toHaveAttribute('href','/MealPlanner');
});
test('shows only the promotion and reveals its conditions on request', async () => {
 const details: CatalogOffer['details'] = { store:'LIDL',productName:'Kaki',packageAmount:1,unit:'pcs',packagePrice:null,bundlePrice:4.99,bundleSize:2,regularPrice:4.99,minimumPackages:2,packageMultiple:2,maximumPackages:6,loyaltyRequired:true,couponRequired:true,validFrom:'2026-11-12',validTo:'2026-11-14',sourceUrl:'https://www.lidl.pl/l/pl/gazetki/gazetka-12-11-czw-kw46/ar/0',conditions:'1+1 gratis. Wymagana aktywacja kuponu.',verifiedAt:'2026-11-11T12:00:00Z' };
 vi.mocked(getOffers).mockResolvedValue({sourceStatus:'LIVE_LEAFLET_REVIEWED',importSummary:{title:'12.11',sourceUrl:details.sourceUrl,pdfSha256:'source',pages:97,candidates:313,reviewedCandidates:313,products:50,priceVariants:85,excludedReasons:{REGIONAL_AVAILABILITY:7},importSeconds:5.4,paidApiCostUsd:'0.00',cacheHit:false},offers:[
  {id:'bundle',version:0,details}, {id:'regular',version:0,details:{...details,packagePrice:4.99,regularPrice:null,bundlePrice:null,bundleSize:null,loyaltyRequired:false,couponRequired:false}},
 ]});
 render(<LanguageProvider initialLocale="pl"><MemoryRouter><ShoppingOffers /></MemoryRouter></LanguageProvider>);
 openPromotions();
 fireEvent.click(screen.getByRole('button',{name:'Pobierz promocje'}));
 expect(await screen.findByText('Kaki')).toBeVisible();
 expect(screen.queryByText(/97 stron|313 ofert|Koszt API|Czas importu|Szczegóły pobierania|REGIONAL_AVAILABILITY/)).not.toBeInTheDocument();
 expect(screen.getAllByRole('checkbox',{name:/Wykorzystaj ofertę/})).toHaveLength(1);
 expect(screen.getByLabelText('Cena regularna')).toHaveTextContent('9,98');
 expect(screen.getByLabelText('Cena regularna').tagName).toBe('S');
 expect(screen.getByText('Wymagany konkretny kupon')).not.toBeVisible();
 expect(screen.queryByRole('link',{name:'Źródło oferty'})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Szczegóły promocji'}));
 expect(screen.getByText('Wymagany konkretny kupon')).toBeVisible();
 expect(screen.getByText('Wymagana karta lojalnościowa')).toBeVisible();
 expect(screen.getByText(/Minimum opakowań: 2.*Maksimum opakowań: 6/)).toBeVisible();
 expect(screen.getAllByText('Kaki')).toHaveLength(1);
 expect(screen.getByText(/4,99.*2 × opakowanie/)).toBeVisible();
 expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
test('changed leaflet reports the review requirement instead of claiming a successful refresh', async () => {
 vi.mocked(getOffers).mockResolvedValue({sourceStatus:'LIVE_LEAFLET_REVIEW_REQUIRED',offers:[]});
 render(<LanguageProvider initialLocale="pl"><MemoryRouter><ShoppingOffers /></MemoryRouter></LanguageProvider>);
 openPromotions();
 fireEvent.click(screen.getByRole('button',{name:'Pobierz promocje'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('Gazetka zmieniła się i wymaga sprawdzenia');
});
test('a retired edition links to current leaflets and drops the stale source link', async () => {
 vi.mocked(getOffers).mockResolvedValue({
  sourceStatus:'LIVE_LEAFLET_EXPIRED', offers:[],
  importSummary:{title:'12.11',sourceUrl:'https://www.lidl.pl/l/pl/gazetki/gazetka-12-11-czw-kw46/ar/0',pdfSha256:'hash',pages:97,candidates:313,reviewedCandidates:313,products:50,priceVariants:85,excludedReasons:{},importSeconds:5,paidApiCostUsd:'0.00',cacheHit:true},
 });
 render(<LanguageProvider initialLocale="pl"><MemoryRouter><ShoppingOffers /></MemoryRouter></LanguageProvider>);
 openPromotions();
 fireEvent.click(screen.getByRole('button',{name:'Pobierz promocje'}));
 expect(await screen.findByText('Zapisana gazetka wygasła.')).toBeVisible();
 expect(screen.getByRole('link',{name:'Zobacz pełne gazetki Lidla'})).toHaveAttribute('href','https://www.lidl.pl/c/nasze-gazetki/s10008614');
 expect(screen.queryByRole('link',{name:'Otwórz gazetkę źródłową'})).not.toBeInTheDocument();
 expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('a failed Lidl import does not claim that there are no current promotions', async () => {
 vi.mocked(getOffers).mockResolvedValueOnce({sourceStatus:'LIVE_LEAFLET_FETCH_FAILED', offers:[]});
 render(<LanguageProvider initialLocale="pl"><MemoryRouter><ShoppingOffers /></MemoryRouter></LanguageProvider>);
 openPromotions();
 fireEvent.click(screen.getByRole('button',{name:'Pobierz promocje'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('Nie udało się pobrać promocji');
 expect(screen.queryByText('Brak aktualnych promocji. Nadal możesz zaplanować posiłki.')).not.toBeInTheDocument();
 expect(screen.getByRole('link',{name:'Mój tydzień'})).toHaveAttribute('href','/MealPlanner');
});

test('a failed refresh still reads the available catalog', async () => {
 vi.mocked(refreshStorePrices).mockRejectedValueOnce(new Error('Too many requests'));
 vi.mocked(getOffers).mockResolvedValue({sourceStatus:'LIVE_LEAFLET_REVIEWED', offers:[]});
 render(<LanguageProvider initialLocale="pl"><MemoryRouter><ShoppingOffers /></MemoryRouter></LanguageProvider>);
 openPromotions();
 fireEvent.click(screen.getByRole('button',{name:'Pobierz promocje'}));
 expect(await screen.findByRole('link',{name:'Mój tydzień'})).toBeVisible();
 expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('counts products rather than price variants and identifies partial coverage', async () => {
 const details: CatalogOffer['details'] = { store:'LIDL',productName:'Masło',packageAmount:200,unit:'g',packagePrice:4.99,minimumPackages:1,packageMultiple:1,maximumPackages:null,loyaltyRequired:false,validFrom:'2026-11-12',validTo:'2026-11-14',sourceUrl:'https://www.lidl.pl/p/maslo/p1',conditions:'Cena regularna',verifiedAt:'2026-11-11T12:00:00Z' };
 vi.mocked(getOffers).mockResolvedValue({sourceStatus:'LIVE_PARTIAL',offers:[
  {id:'regular',version:0,details},
  {id:'coupon',version:0,details:{...details,packagePrice:2.49,regularPrice:4.99,conditions:'Cena z kuponem',loyaltyRequired:true}},
  {id:'cabbage',version:0,details:{...details,productName:'Kapusta stożkowa',conditions:'Oferta z gazetki',sourceUrl:'https://www.lidl.pl/p/kapusta/p2'}},
 ]});
 render(<LanguageProvider initialLocale="pl"><MemoryRouter><ShoppingOffers /></MemoryRouter></LanguageProvider>);
 openPromotions();
 fireEvent.click(screen.getByRole('button',{name:'Pobierz promocje'}));
 expect(await screen.findByText('Dostępne produkty z obsługiwaną ceną: 2. Wybierz w tygodniu dni i posiłki.')).toBeVisible();
 expect(screen.getByText(/To część oferty Lidla, nie pełna gazetka/)).toBeVisible();
 expect(screen.getByRole('link',{name:'Zobacz pełne gazetki Lidla'})).toHaveAttribute('href','https://www.lidl.pl/c/nasze-gazetki/s10008614');
});

test('fetching and reopening offers never writes planning defaults and My week returns to its plan', async () => {
 localStorage.setItem('recipeai-offers-ready','2026-12-01');
 vi.mocked(getOffers).mockResolvedValue({sourceStatus:'LIVE_PARTIAL',offers:[]});
 render(<LanguageProvider initialLocale="pl"><MemoryRouter><ShoppingOffers planId="my-plan"/></MemoryRouter></LanguageProvider>);
 openPromotions(); fireEvent.click(screen.getByRole('button',{name:'Pobierz promocje'}));
 await screen.findByRole('link',{name:'Mój tydzień'});
 expect(screen.getByRole('link',{name:'Mój tydzień'})).toHaveAttribute('href','/MealPlanner?plan=my-plan');
 expect(localStorage.getItem('recipeai-offers-ready')).toBe('2026-12-01');
 openPromotions(); openPromotions();
 expect(refreshStorePrices).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByRole('button',{name:'Pobierz promocje'}));
 await screen.findByText('Brak aktualnych promocji. Nadal możesz zaplanować posiłki.');
 expect(refreshStorePrices).toHaveBeenCalledTimes(2);
});

test('the admin panel reads cached diagnostics and displays the record count separately from reasons', async () => {
 vi.mocked(getOffers).mockResolvedValue({sourceStatus:'LIVE_LEAFLET_REVIEWED',offers:[],importSummary:{title:'12.11',sourceUrl:'https://www.lidl.pl/c/nasze-gazetki/s10008614',pdfSha256:'hash',pages:97,candidates:313,reviewedCandidates:313,products:50,priceVariants:85,excludedReasons:{REGIONAL_AVAILABILITY:7, OUT_OF_SCOPE:3},importSeconds:5.4,paidApiCostUsd:'0.00',cacheHit:true,
  diagnostics:{priceAnchors:320,needsReview:244,rejected:7,duplicates:12,ocrPages:[],ocrCalls:0,ocrCacheHits:0,pdfSeconds:5.4,ocrSeconds:0,partialReason:null}}});
 render(<LanguageProvider initialLocale="pl"><OfferImportAdmin/></LanguageProvider>);
 fireEvent.click(screen.getByRole('button',{name:'Wczytaj importy i oferty'}));
 const diagnostics=await screen.findByText('Diagnostyka importu gazetki'); fireEvent.click(diagnostics);
 expect(screen.getByText(/Odczytane strony: 97/)).toBeVisible();
 expect(screen.getByText(/Odrzucone oferty: 7/)).toBeVisible();
 expect(screen.getByText(/Koszt API: 0.00 USD/)).toBeVisible();
 expect(screen.getByText('REGIONAL_AVAILABILITY: 7')).toBeVisible();
 expect(refreshStorePrices).not.toHaveBeenCalled();
 expect(vi.mocked(apiClient).mock.calls.every(call=>call[1]!==true)).toBe(true);
});

test('shows the current edition and still uses saved prices when the refresh is rate limited', async () => {
 vi.mocked(refreshStorePrices).mockRejectedValueOnce(new Error('Too many requests'));
 const sourceUrl = 'https://www.lidl.pl/l/pl/gazetki/gazetka-30-11-pon-kw49/ar/0?_ab=1';
 vi.mocked(getOffers).mockResolvedValue({
  sourceStatus:'LIVE_LEAFLET_AUTOMATIC', offers:[],
  importSummary:{title:'30.11',sourceUrl,pdfSha256:'hash',pages:106,candidates:344,reviewedCandidates:0,products:12,priceVariants:17,
    excludedReasons:{},importSeconds:8,paidApiCostUsd:'0.00',cacheHit:false},
 });
 render(<LanguageProvider initialLocale="pl"><MemoryRouter><ShoppingOffers /></MemoryRouter></LanguageProvider>);
 openPromotions();
 fireEvent.click(screen.getByRole('button',{name:'Pobierz promocje'}));
 expect(await screen.findByText('Lidl · 30.11')).toBeVisible();
 expect(screen.getByRole('link',{name:'Otwórz gazetkę źródłową'})).toHaveAttribute('href',sourceUrl);
 expect(screen.queryByText(/sprawdzono 0 ofert/)).not.toBeInTheDocument();
 expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
