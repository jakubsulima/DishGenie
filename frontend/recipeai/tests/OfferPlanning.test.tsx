import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, MemoryRouter, RouterProvider, useLocation } from 'react-router-dom';
import { beforeEach, expect, test, vi } from 'vitest';
import { useState } from 'react';
import { LanguageProvider } from '../src/context/languageContext';
import ShoppingOffers from '../src/components/ShoppingOffers';
import MealPlanForm from '../src/components/MealPlanForm';
import OfferPicker from '../src/components/OfferPicker';
import SimplePlanStart from '../src/components/SimplePlanStart';
import { getOffers, refreshStorePrices } from '../src/lib/planPricing';
import type { CatalogOffer } from '../src/lib/planPricing';
import { getShoppingPreferences, localDateInput, type PlanSettings } from '../src/lib/mealPlans';
import type { OfferSelectionDraft } from '../src/lib/offerSelection';
vi.mock('../src/context/context',()=>({useUser:()=>({user:{id:7,email:'test@example.test'}})}));
vi.mock('../src/context/fridgeContext',()=>({useFridge:()=>({fridgeItems:[{id:12,name:'rice',amount:200,unit:'g',expirationDate:null,quantityAccuracy:'EXACT'}]})}));
vi.mock('../src/lib/planPricing',()=>({getOffers:vi.fn(),refreshStorePrices:vi.fn().mockResolvedValue([])}));
vi.mock('../src/lib/mealPlans',async original=>({...await original<typeof import('../src/lib/mealPlans')>(),getShoppingPreferences:vi.fn()}));
vi.mock('../src/lib/weekCycle',async original=>({...await original<typeof import('../src/lib/weekCycle')>(),readyPortions:vi.fn().mockResolvedValue([])}));
const preferences:PlanSettings & {cyclePreferences:boolean}={requestId:'pref',startDate:localDateInput(),dayCount:3,servings:2,mealTypes:['LUNCH'],stores:['BIEDRONKA'],budget:null,locale:'pl',maxMinutes:45,planningMode:'PRACTICAL',cyclePreferences:true};
const offer:CatalogOffer={id:'chicken',version:0,ingredientKey:'chicken',details:{store:'LIDL',productName:'Chicken',packageAmount:500,unit:'g',packagePrice:5,regularPrice:10,minimumPackages:1,packageMultiple:1,maximumPackages:2,loyaltyRequired:true,couponRequired:true,validFrom:localDateInput(),validTo:localDateInput(3),sourceUrl:'https://www.lidl.pl/p/chicken',conditions:'Specific coupon, max 2 packages',verifiedAt:new Date().toISOString()}};
beforeEach(()=>{vi.clearAllMocks();localStorage.clear();vi.mocked(getShoppingPreferences).mockResolvedValue(preferences);vi.mocked(refreshStorePrices).mockReset().mockResolvedValue([]);vi.mocked(getOffers).mockReset().mockResolvedValue({offers:[offer],sourceStatus:'LIVE_PARTIAL'});});
const language=(element:React.ReactNode)=><LanguageProvider initialLocale="en">{element}</LanguageProvider>;
const draft:OfferSelectionDraft={userId:7,stores:['LIDL'],shoppingDate:localDateInput(),selectedOffers:['chicken'],loyaltyStores:['LIDL'],confirmedCouponOffers:['chicken']};

test('the simplified planner can start without promotions after offers load', async () => {
  const create = vi.fn().mockResolvedValue(undefined);
  render(language(<SimplePlanStart scope="simple-form:7" userId={7} offerSelection={draft}
    busy={false} onCreate={create} onDraftChange={vi.fn()} />));

  expect(await screen.findByRole('checkbox', { name: /Use offer: Chicken/ })).toBeChecked();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Build meal plan' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Plan without promotions' }));

  expect(create).toHaveBeenCalledWith(expect.objectContaining({
    planningMode: 'PRACTICAL',
    shopping: expect.objectContaining({ shoppingDate: null, selectedOffers: [], confirmedCouponOffers: [] }),
  }));
  await screen.findByRole('button', { name: 'Continue planning' });
  expect(getOffers).toHaveBeenCalledExactlyOnceWith(['LIDL'], localDateInput(), { forPlanning: true, signal: expect.any(AbortSignal) });
});

test('planning refreshes the complete catalog and asks for review when selected terms change', async () => {
  const create = vi.fn().mockResolvedValue(undefined);
  const revised = { ...offer, version: 1, details: { ...offer.details, maximumPackages: 1 } };
  vi.mocked(getOffers).mockResolvedValueOnce({ offers: [offer], sourceStatus: 'LIVE_PARTIAL' });
  vi.mocked(getOffers).mockResolvedValue({ offers: [revised], sourceStatus: 'LIVE_PARTIAL' });
  render(language(<SimplePlanStart scope="simple-form:7" userId={7} offerSelection={draft}
    busy={false} onCreate={create} onDraftChange={vi.fn()} />));

  const choice = await screen.findByRole('checkbox', { name: /Use offer: Chicken/ });
  expect(choice).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Build meal plan' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Promotions changed');
  expect(choice).not.toBeChecked();
  expect(create).not.toHaveBeenCalled();

  fireEvent.click(choice);
  fireEvent.click(screen.getByRole('button', { name: 'Build meal plan' }));
  await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({
    planningMode: 'PROMOTIONS_FIRST',
    shopping: expect.objectContaining({ selectedOffers: ['chicken'], confirmedCouponOffers: ['chicken'] }),
  })));
  expect(vi.mocked(getOffers).mock.calls).toEqual(Array.from({ length: 3 }, () => [
    ['LIDL'], localDateInput(), { forPlanning: true, signal: expect.any(AbortSignal) },
  ]));
  await screen.findByRole('button', { name: 'Continue planning' });
});

test('a failed source refresh keeps cached offers visible and leaves practical planning available', async () => {
  const create = vi.fn().mockResolvedValue(undefined);
  vi.mocked(getOffers).mockResolvedValueOnce({ offers: [offer], sourceStatus: 'LIVE_PARTIAL' });
  vi.mocked(getOffers).mockResolvedValueOnce({ offers: [offer], sourceStatus: 'LIVE_LEAFLET_FETCH_FAILED' });
  render(language(<SimplePlanStart scope="simple-form:7" userId={7} offerSelection={draft}
    busy={false} onCreate={create} onDraftChange={vi.fn()} />));

  const choice = await screen.findByRole('checkbox', { name: /Use offer: Chicken/ });
  fireEvent.click(screen.getByRole('button', { name: 'Build meal plan' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not check the current promotions');
  expect(choice).toBeChecked();
  expect(create).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Plan without promotions' }));
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ planningMode: 'PRACTICAL' }));
  await screen.findByRole('button', { name: 'Continue planning' });
});

test('refreshing only verification metadata keeps the selected offer', async () => {
  const create = vi.fn().mockResolvedValue(undefined);
  const previous = { ...offer, version: 1, details: { ...offer.details, version: 0 } };
  const verified = { ...offer, version: 2, details: { ...offer.details, version: 1, verifiedAt: '2026-01-02T00:00:00Z' } };
  vi.mocked(getOffers).mockResolvedValueOnce({ offers: [previous], sourceStatus: 'LIVE_PARTIAL' });
  vi.mocked(getOffers).mockResolvedValueOnce({ offers: [], sourceStatus: 'LIVE_REFRESHING' });
  vi.mocked(getOffers).mockResolvedValueOnce({ offers: [verified], sourceStatus: 'LIVE_PARTIAL' });
  render(language(<SimplePlanStart scope="simple-form:7" userId={7} offerSelection={draft}
    busy={false} onCreate={create} onDraftChange={vi.fn()} />));

  expect(await screen.findByRole('checkbox', { name: /Use offer: Chicken/ })).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Build meal plan' }));
  await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({
    shopping: expect.objectContaining({ selectedOffers: ['chicken'], confirmedCouponOffers: ['chicken'] }),
  })), { timeout: 4000 });
  await screen.findByRole('button', { name: 'Continue planning' });
});

test('explicit product and coupon choices move into the planner while ordinary viewing changes no defaults',async()=>{
 const create=vi.fn();
 function Next(){const {state}=useLocation();return <MealPlanForm busy={false} onCreate={create} offerSelection={state?.offerSelection}/>;}
 const router=createMemoryRouter([{path:'/ShoppingList',element:<ShoppingOffers/>},{path:'/MealPlanner',element:<Next/>}],{initialEntries:['/ShoppingList']});
 render(language(<RouterProvider router={router}/>));
 fireEvent.click(screen.getByRole('button',{name:'Promotions'})); fireEvent.click(screen.getByRole('button',{name:'Load offers'}));
 await screen.findByText('Chicken');
 const select=screen.getByRole('checkbox',{name:/Use offer: Chicken/}); expect(select).toBeDisabled();
 expect(screen.queryByRole('link',{name:'New plan from selected promotions'})).not.toBeInTheDocument();
 fireEvent.click(screen.getByLabelText('Lidl Plus')); expect(select).toBeEnabled();
 expect(screen.getByText('Coupon',{exact:true})).toBeVisible(); fireEvent.click(select);
 fireEvent.click(screen.getByRole('button',{name:'Promotions'})); fireEvent.click(screen.getByRole('button',{name:'Promotions'}));
 expect(select).toBeChecked(); expect(screen.getByText(/−50%/)).toBeVisible();
 expect(localStorage.getItem('recipeai-offers-ready')).toBeNull();
 fireEvent.click(screen.getByRole('link',{name:'New plan from selected promotions'}));
 await waitFor(()=>expect(screen.getByRole('button',{name:'Plan the week'})).toBeEnabled());
 expect(router.state.location.search).toBe('?new=1');
 expect(screen.getByLabelText('Planning style')).toHaveValue('PROMOTIONS_FIRST');
 expect(await screen.findByRole('checkbox',{name:/Use offer: Chicken/})).toBeChecked();
 expect(screen.queryByRole('checkbox',{name:'I confirm I can use this specific coupon'})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Plan the week'}));
 expect(create).toHaveBeenCalledWith(expect.objectContaining({planningMode:'PROMOTIONS_FIRST',dayCount:3,stores:['LIDL'],shopping:expect.objectContaining({selectedOffers:['chicken'],confirmedCouponOffers:['chicken'],loyaltyStores:['LIDL'],shoppingDate:localDateInput()})}));
});

test('another account cannot inherit a selection and a durable request takes priority',async()=>{
 const create=vi.fn();
 const view=render(language(<MemoryRouter><MealPlanForm busy={false} onCreate={create} offerSelection={{...draft,userId:8}}/></MemoryRouter>));
 await waitFor(()=>expect(screen.getByRole('button',{name:'Plan the week'})).toBeEnabled());
 fireEvent.click(screen.getByRole('button',{name:'Plan the week'}));
 expect(create).toHaveBeenLastCalledWith(expect.objectContaining({planningMode:'PRACTICAL',stores:['BIEDRONKA'],shopping:expect.objectContaining({selectedOffers:[]})}));
 view.unmount(); localStorage.clear(); create.mockClear();
 localStorage.setItem('recipeai-cycle-intent:form:7',JSON.stringify({requestId:'pending',body:preferences}));
 render(language(<MemoryRouter><MealPlanForm busy={false} onCreate={create} offerSelection={draft}/></MemoryRouter>));
 await waitFor(()=>expect(screen.getByRole('button',{name:'Plan the week'})).toBeEnabled()); fireEvent.click(screen.getByRole('button',{name:'Plan the week'}));
 expect(create).toHaveBeenCalledWith(expect.objectContaining({requestId:'pending',planningMode:'PRACTICAL',stores:['BIEDRONKA']}));
});

test('recommendations stay compact and selected products survive hiding the full catalog',()=>{
 const offers=Array.from({length:16},(_,n)=>({...offer,id:`offer-${n}`,ingredientKey:`ingredient-${n}`,details:{...offer.details,productName:`Product ${n}`,loyaltyRequired:false,couponRequired:false}}));
 function Picker(){const [selected,setSelected]=useState<string[]>([]);return <OfferPicker offers={offers} stores={['LIDL']} loyaltyStores={[]} confirmed={[]} selected={selected} onSelected={setSelected} onConfirmed={()=>{}}/>;}
 render(language(<Picker/>));
 expect(screen.getAllByRole('checkbox')).toHaveLength(12);
 fireEvent.click(screen.getByRole('button',{name:'Show all products (16)'})); fireEvent.click(screen.getByRole('checkbox',{name:/Use offer: Product 15/}));
 fireEvent.click(screen.getByRole('button',{name:'Show recommended products'}));
 expect(screen.getByRole('checkbox',{name:/Use offer: Product 15/})).toBeChecked(); expect(screen.getByText('Selected products: 1')).toBeVisible();
});

test('recommendations include meat even when fruit dominates the discount ranking, and filters search the entire catalog',()=>{
 const fruit=Array.from({length:16},(_,n)=>({...offer,id:`fruit-${n}`,ingredientKey:`fruit-${n}`,details:{...offer.details,category:'FRUIT',productName:`Fruit ${n}`,loyaltyRequired:false,couponRequired:false}}));
 const meat={...offer,details:{...offer.details,category:'MEAT_FISH',productName:'Mięso mielone',loyaltyRequired:false,couponRequired:false}};
 function Picker(){const [selected,setSelected]=useState<string[]>([]);return <OfferPicker offers={[...fruit,meat]} stores={['LIDL']} loyaltyStores={[]} selected={selected} confirmed={[]} onSelected={setSelected} onConfirmed={()=>{}}/>;}
 render(language(<Picker/>));
 const choice=screen.getByRole('checkbox',{name:/Use offer: Mięso mielone/});
 expect(choice).toBeVisible(); expect(screen.getAllByRole('checkbox')).toHaveLength(12);
 expect(screen.getByRole('option',{name:'Meat and fish (1)'})).toBeInTheDocument();
 fireEvent.click(choice);
 fireEvent.change(screen.getByLabelText('Product category'),{target:{value:'FRUIT'}});
 expect(screen.getAllByRole('checkbox')).toHaveLength(16);
 fireEvent.change(screen.getByLabelText('Search promotions'),{target:{value:'Fruit 15'}});
 expect(screen.getAllByRole('checkbox')).toHaveLength(1);
 expect(screen.getByRole('checkbox',{name:/Use offer: Fruit 15/})).toBeVisible();
 expect(screen.getByText('Selected products: 1')).toBeVisible();
 fireEvent.click(screen.getByRole('button',{name:'Clear filters'}));
 fireEvent.change(screen.getByLabelText('Product category'),{target:{value:'MEAT_FISH'}});
 expect(screen.getAllByRole('checkbox')).toHaveLength(1);
 expect(screen.getByRole('checkbox',{name:/Use offer: Mięso mielone/})).toBeChecked();
 fireEvent.change(screen.getByLabelText('Search promotions'),{target:{value:'mieso'}});
 expect(screen.getByRole('checkbox',{name:/Use offer: Mięso mielone/})).toBeChecked();
 fireEvent.change(screen.getByLabelText('Product category'),{target:{value:'DAIRY'}});
 expect(screen.getByText(/No matching promotions/)).toBeVisible();
 expect(screen.getByText('Selected products: 1')).toBeVisible();
});

test('regular prices are not choices and details toggle without losing coupon consent or selection',()=>{
 function Picker(){const [selected,setSelected]=useState<string[]>([]);const [confirmed,setConfirmed]=useState<string[]>([]);return <OfferPicker offers={[offer,{...offer,id:'regular',details:{...offer.details,packagePrice:10,regularPrice:null,loyaltyRequired:false,couponRequired:false,conditions:'Gazetka Lidla, str. 2. Cena poza promocją podana przez sklep.'}},{...offer,id:'orphan-regular',ingredientKey:'other',details:{...offer.details,productName:'Regular product',conditions:'Cena regularna'}}]} stores={['LIDL']} loyaltyStores={['LIDL']} selected={selected} confirmed={confirmed} onSelected={setSelected} onConfirmed={setConfirmed}/>;}
 render(language(<Picker/>));
 expect(screen.getAllByRole('checkbox',{name:/Use offer:/})).toHaveLength(1);
 expect(screen.queryByText('Regular product')).not.toBeInTheDocument();
 expect(screen.getByLabelText('Regular price')).toHaveTextContent('PLN 10.00');
 expect(screen.getByText(offer.details.conditions)).not.toBeVisible();
 fireEvent.click(screen.getByRole('checkbox',{name:/Use offer: Chicken/}));
 const details=screen.getByRole('button',{name:'Promotion details'});
 expect(details).toHaveTextContent('');
 expect(details).toHaveAttribute('aria-expanded','false');
 fireEvent.click(details); expect(screen.getByText(offer.details.conditions)).toBeVisible();
 fireEvent.click(details); expect(screen.getByText(offer.details.conditions)).not.toBeVisible();
 expect(screen.getByRole('checkbox',{name:/Use offer: Chicken/})).toBeChecked();
 expect(screen.queryByRole('checkbox',{name:'I confirm I can use this specific coupon'})).not.toBeInTheDocument();
});

test('changing the shopping date invalidates the previous selection before starting a new plan',async()=>{
 render(language(<MemoryRouter><ShoppingOffers/></MemoryRouter>));
 fireEvent.click(screen.getByRole('button',{name:'Promotions'})); fireEvent.click(screen.getByRole('button',{name:'Load offers'})); await screen.findByText('Chicken');
 fireEvent.click(screen.getByLabelText('Lidl Plus')); fireEvent.click(screen.getByRole('checkbox',{name:/Use offer: Chicken/}));
 fireEvent.change(screen.getByLabelText('Shopping date'),{target:{value:localDateInput(1)}});
 expect(screen.queryByRole('link',{name:'New plan from selected promotions'})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Load offers'})); await screen.findByText('Chicken');
 expect(getOffers).toHaveBeenLastCalledWith(['LIDL'], localDateInput(1), { forPlanning: false, signal: expect.any(AbortSignal) });
 expect(screen.getByRole('checkbox',{name:/Use offer: Chicken/})).not.toBeChecked();
});

test('selecting a coupon offer carries its eligibility and removing or replacing it clears eligibility',()=>{
 const alternative={...offer,id:'no-coupon',details:{...offer.details,packagePrice:6,couponRequired:false,loyaltyRequired:false}};
 function Picker(){
  const [selected,setSelected]=useState<string[]>([]); const [confirmed,setConfirmed]=useState<string[]>([]); const [loyalty,setLoyalty]=useState<('LIDL'|'BIEDRONKA')[]>(['LIDL']);
  return <><OfferPicker offers={[offer,alternative]} stores={['LIDL']} loyaltyStores={loyalty} selected={selected} confirmed={confirmed} onSelected={setSelected} onConfirmed={setConfirmed} onLoyaltyChange={setLoyalty}/><output aria-label="Coupon eligibility">{confirmed.join(',')}</output></>;
 }
 render(language(<Picker/>));
 const [coupon,ordinary]=screen.getAllByRole('checkbox',{name:/Use offer: Chicken/});
 expect(screen.getByLabelText('Coupon eligibility')).toBeEmptyDOMElement();
 fireEvent.click(coupon); expect(screen.getByLabelText('Coupon eligibility')).toHaveTextContent('chicken');
 fireEvent.click(coupon); expect(screen.getByLabelText('Coupon eligibility')).toBeEmptyDOMElement();
 fireEvent.click(coupon); fireEvent.click(ordinary);
 expect(ordinary).toBeChecked(); expect(coupon).not.toBeChecked(); expect(screen.getByLabelText('Coupon eligibility')).toBeEmptyDOMElement();
 fireEvent.click(coupon); fireEvent.click(screen.getByLabelText('Lidl Plus'));
 expect(coupon).not.toBeChecked(); expect(coupon).toBeDisabled(); expect(screen.getByLabelText('Coupon eligibility')).toBeEmptyDOMElement();
});


test('equivalent promotions from different sources appear once and keep the selected coupon variant',()=>{
 const duplicate={...offer,id:'duplicate-chicken',sourceType:'LIDL_LEAFLET_OCR',details:{...offer.details,
   sourceUrl:'https://www.lidl.pl/p/another-source',verifiedAt:new Date(Date.now()-1000).toISOString(),
   conditions:'Gazetka Lidla, str. 53. Specific coupon, max 2 packages'}};
 function Picker(){
  const [selected,setSelected]=useState(['duplicate-chicken']);
  const [confirmed,setConfirmed]=useState(['duplicate-chicken']);
  return <><OfferPicker offers={[offer,duplicate]} stores={['LIDL']} loyaltyStores={['LIDL']} selected={selected} confirmed={confirmed}
    onSelected={setSelected} onConfirmed={setConfirmed}/><output aria-label="Selected offers">{selected.join(',')}</output>
    <output aria-label="Coupon eligibility">{confirmed.join(',')}</output></>;
 }
 render(language(<Picker/>));
 expect(screen.getAllByRole('checkbox',{name:/Use offer: Chicken/})).toHaveLength(1);
 const choice=screen.getByRole('checkbox',{name:/Use offer: Chicken/});
 expect(choice).toBeChecked();
 fireEvent.click(screen.getByRole('button',{name:'Promotion details'}));
 expect(screen.getAllByRole('link',{name:'Offer source'})).toHaveLength(1);
 expect(screen.getByRole('link',{name:'Offer source'})).toHaveAttribute('href',duplicate.details.sourceUrl);
 fireEvent.click(choice);
 expect(screen.getByLabelText('Selected offers')).toBeEmptyDOMElement();
 expect(screen.getByLabelText('Coupon eligibility')).toBeEmptyDOMElement();
});

test('selecting another promotion clears hidden duplicate variant and coupon ids',()=>{
 const duplicate={...offer,id:'duplicate-chicken'};
 const alternative={...offer,id:'ordinary-chicken',details:{...offer.details,packagePrice:6,loyaltyRequired:false,couponRequired:false}};
 function Picker(){
  const [selected,setSelected]=useState(['duplicate-chicken']);const [confirmed,setConfirmed]=useState(['duplicate-chicken']);
  return <><OfferPicker offers={[offer,duplicate,alternative]} stores={['LIDL']} loyaltyStores={['LIDL']} selected={selected} confirmed={confirmed}
    onSelected={setSelected} onConfirmed={setConfirmed}/><output aria-label="Selected offers">{selected.join(',')}</output>
    <output aria-label="Coupon eligibility">{confirmed.join(',')}</output></>;
 }
 render(language(<Picker/>));
 expect(screen.getAllByRole('checkbox',{name:/Use offer: Chicken/})).toHaveLength(2);
 fireEvent.click(screen.getByRole('checkbox',{name:/Use offer: Chicken · PLN\s+6\.00/}));
 expect(screen.getByLabelText('Selected offers')).toHaveTextContent(/^ordinary-chicken$/);
 expect(screen.getByLabelText('Coupon eligibility')).toBeEmptyDOMElement();
});

test('equal prices with different quantities or purchase conditions stay separate choices',()=>{
 const variants=[offer,
  {...offer,id:'larger',details:{...offer.details,packageAmount:1000}},
  {...offer,id:'minimum',details:{...offer.details,minimumPackages:2}},
  {...offer,id:'ordinary',details:{...offer.details,loyaltyRequired:false,couponRequired:false}},
  {...offer,id:'different-terms',details:{...offer.details,conditions:'Different store coupon, max 2 packages'}}];
 render(language(<OfferPicker offers={variants} stores={['LIDL']} loyaltyStores={['LIDL']} selected={[]} confirmed={[]}
   onSelected={vi.fn()} onConfirmed={vi.fn()}/>));
 expect(screen.getAllByRole('checkbox',{name:/Use offer: Chicken/})).toHaveLength(5);
});

test('refreshing planner promotions forces an import, keeps the visible choices and waits for completion', async () => {
  let finishRefresh!: () => void;
  vi.mocked(refreshStorePrices).mockImplementationOnce(() => new Promise(resolve => { finishRefresh = () => resolve([]); }));
  const create = vi.fn().mockResolvedValue(undefined);
  render(language(<SimplePlanStart scope="refresh-plan" userId={7} offerSelection={draft} busy={false} onCreate={create} onDraftChange={vi.fn()} />));
  expect(await screen.findByRole('checkbox', { name: /Use offer: Chicken/ })).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh promotions' }));
  expect(screen.getByRole('button', { name: 'Refreshing promotions…' })).toBeDisabled();
  expect(screen.getByRole('checkbox', { name: /Use offer: Chicken/ })).toBeChecked();
  const extra = { ...offer, id: 'rice-new', ingredientKey: 'rice', details: { ...offer.details, productName: 'New rice', loyaltyRequired: false, couponRequired: false } };
  vi.mocked(getOffers).mockResolvedValueOnce({ offers: [], sourceStatus: 'LIVE_REFRESHING' })
    .mockResolvedValue({ offers: [offer, extra], sourceStatus: 'LIVE_LEAFLET_AUTOMATIC' });
  finishRefresh();
  await waitFor(() => expect(getOffers).toHaveBeenCalledTimes(2));
  expect(screen.getByRole('checkbox', { name: /Use offer: Chicken/ })).toBeChecked();
  await screen.findByRole('checkbox', { name: /Use offer: New rice/ }, { timeout: 3500 });
  expect(screen.getByRole('button', { name: 'Refresh promotions' })).toBeEnabled();
  expect(refreshStorePrices).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('checkbox', { name: /Use offer: Chicken/ })).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Build meal plan' }));
  await waitFor(() => expect(create).toHaveBeenCalledWith(expect.objectContaining({ shopping: expect.objectContaining({ selectedOffers: ['chicken'], confirmedCouponOffers: ['chicken'] }) })));
});

test('a rejected refresh keeps saved offers and selections and explains when retrying is allowed', async () => {
  vi.mocked(refreshStorePrices).mockRejectedValueOnce({ status: 429 });
  render(language(<SimplePlanStart scope="refresh-limit" userId={7} offerSelection={draft} busy={false} onCreate={vi.fn()} onDraftChange={vi.fn()} />));
  expect(await screen.findByRole('checkbox', { name: /Use offer: Chicken/ })).toBeChecked();
  fireEvent.click(screen.getByRole('button', { name: 'Refresh promotions' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Please wait before refreshing store prices again.');
  expect(screen.getByRole('checkbox', { name: /Use offer: Chicken/ })).toBeChecked();
  expect(screen.getByRole('button', { name: 'Refresh promotions' })).toBeEnabled();
  expect(getOffers).toHaveBeenCalledTimes(1);
});

test('leaving the catalog during a refresh prevents its late response from replacing the new date', async () => {
  let finishRefresh!: () => void;
  vi.mocked(refreshStorePrices).mockImplementationOnce(() => new Promise(resolve => { finishRefresh = () => resolve([]); }));
  render(language(<SimplePlanStart scope="refresh-date" userId={7} offerSelection={draft} busy={false} onCreate={vi.fn()} onDraftChange={vi.fn()} />));
  await screen.findByRole('checkbox', { name: /Use offer: Chicken/ });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh promotions' }));
  fireEvent.click(screen.getByText('Plan settings'));
  fireEvent.change(screen.getByLabelText('Shopping date'), { target: { value: localDateInput(1) } });
  await waitFor(() => expect(getOffers).toHaveBeenLastCalledWith(['LIDL'], localDateInput(1), { signal: expect.any(AbortSignal), forPlanning: true }));
  finishRefresh();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Refresh promotions' })).toBeEnabled());
  expect(getOffers).toHaveBeenCalledTimes(2);
});
