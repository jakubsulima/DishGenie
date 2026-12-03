import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../context/languageContext';
import { useFridge, UNIT_OPTIONS, type unitType } from '../context/fridgeContext';
import PlannerDialog from './PlannerDialog';
import PlannerMenu from './PlannerMenu';
import ShoppingSections from './ShoppingSections';
import useShoppingScrollAnchor from '../hooks/useShoppingScrollAnchor';
import type { ShoppingSection } from '../lib/shoppingSections';
import useShoppingTripQueue from '../hooks/useShoppingTripQueue';
import ShoppingActionBar from './ShoppingActionBar';
import { shoppingQuantity } from '../lib/shoppingQuantity';
import type { TripEdit } from '../lib/shoppingTripQueue';
import { shoppingSection } from '../lib/shoppingSections';
import { type FridgeOperationReviewChange } from './FridgeOperationReview';
import { addTripLine, confirmTrip, retryTripImport, getTrip, undoTripImport, replayPendingTrip, type ShoppingTrip, type TripLine } from '../lib/weekCycle';
import { cycleError } from '../lib/cycleErrors';
import { captureEvent } from '../lib/posthog';

export default function ShoppingTripPanel({ trip: initial, onSaved, embedded = false, extraMenuItems }: {trip: ShoppingTrip; onSaved: (trip: ShoppingTrip)=>void; embedded?: boolean; extraMenuItems?: ReactNode}) {
  const { t, locale } = useLanguage(); const { refreshFridgeItems } = useFridge();
  useEffect(()=>{captureEvent('shopping_trip_opened',{itemCount:initial.trip.lines.length,completed:initial.status==='COMPLETED'});},[initial.id,initial.status,initial.trip.lines.length]);
  const { queue, trip, displayed, edits, syncing, error: syncError } = useShoppingTripQueue(initial, onSaved); const [busy,setBusy] = useState(false);const [error,setError] = useState('');
  const [review,setReview] = useState(false);const [retryMode,setRetryMode]=useState(false);const [changes,setChanges] = useState<FridgeOperationReviewChange[]>([]);
  const [prices,setPrices] = useState<Record<string,string>>({});const [name,setName] = useState('');const [amount,setAmount] = useState('');const [unit,setUnit] = useState<unitType>('');
  const working = useRef(false); const mounted = useRef(true);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const save = (saved: ShoppingTrip) => {queue.receive(saved);onSaved(saved);};
  const run = async (work: ()=>Promise<ShoppingTrip>) => {
    if(working.current)return;working.current=true;setBusy(true);setError('');
    try {const saved=await work();if(mounted.current)save(saved);}
    catch(error) {if(mounted.current){setError(`${cycleError(error,t)} ${t('Could not save. Your pending action is kept. Retry after reconnecting.')}`);const status=error&&typeof error==='object'&&'status'in error?Number(error.status):0;
      if([400,403,404,409,422].includes(status)){try{const latest=await getTrip(initial.id);if(mounted.current)save(latest);}catch{/* Retain the last confirmed snapshot. */}}}}
    finally {working.current=false;if(mounted.current)setBusy(false);}
  };
  const finish = (retry=false) => {
    setRetryMode(retry);setPrices(retry?Object.fromEntries(trip.trip.lines.filter(line=>line.actualPrice!==null).map(line=>[line.id,String(line.actualPrice)])):{});
    setChanges(trip.trip.lines.filter(l=>l.state==='IN_BASKET'&&(!retry||l.importStatus!=='IMPORTED')).map(l=>{
      const amount=retry?l.purchasedAmount:l.source==='PLAN'&&(l.needsReview||l.toBuy===null)?null:l.suggestedAmount;
      const unit=retry?l.purchasedUnit:l.unit;
      return {key:l.id,name:l.name,amount:amount==null?'':String(amount),unit:UNIT_OPTIONS.includes(unit as unitType)?unit as unitType:'',selected:retry?l.importToFridge:l.source==='PLAN',quantityAccuracy:amount==null?'UNKNOWN':'EXACT'};
    }));
    setReview(true);
  };
  const complete = () => void run(async()=>{
    const saved=await (retryMode?retryTripImport:confirmTrip)(trip,changes.map(c=>({lineId:c.key,amount:c.quantityAccuracy==='UNKNOWN'||!c.amount?null:Number(c.amount),unit:c.unit||null,importToFridge:c.selected,actualPrice:prices[c.key]?Number(prices[c.key]):null})));
    if(mounted.current)setReview(false);await refreshFridgeItems();captureEvent('shopping_trip_completed',{itemCount:changes.length,importedCount:saved.trip.lines.filter(l=>l.importStatus==='IMPORTED').length});return saved;
  });
  useEffect(()=>{
    let ignore=false;
    const replay=async()=>{
      if(working.current)return;
      try { const saved=await replayPendingTrip(initial.id); if(saved&&!ignore){queue.receive(saved);onSaved(saved);} }
      catch { if(!ignore)setError(t('Could not save. Your pending action is kept. Retry after reconnecting.')); }
    };
    void replay();window.addEventListener('online',replay);
    return()=>{ignore=true;window.removeEventListener('online',replay);};
  },[initial.id,onSaved,t,queue]);
  const [addOpen,setAddOpen]=useState(false);
  const [stockLine,setStockLine]=useState<TripLine|null>(null);
  const [stockAmount,setStockAmount]=useState('');const [stockUnit,setStockUnit]=useState<unitType>('');
  const [undo,setUndo]=useState<{name:string;edit:TripEdit}|null>(null);
  useEffect(()=>{if(!undo)return;const timer=window.setTimeout(()=>setUndo(null),6000);return()=>window.clearTimeout(timer);},[undo]);
  const rememberRow=useShoppingScrollAnchor();
  const changeLine=(line:TripLine,state:TripLine['state'])=>{
    rememberRow(line.id);
    queue.enqueue({lineId:line.id,state});
    setUndo({name:line.name,edit:{lineId:line.id,state:line.state}});
  };
  const pending=edits.length>0;
  const completeStatus=trip.status==='COMPLETED';
  const defaultStore=trip.trip.lines.find(l=>l.store)?.store ?? '';
  const grouped=[...displayed.trip.lines].sort((a,b)=>`${a.store??defaultStore}|${a.department}`.localeCompare(`${b.store??defaultStore}|${b.department}`));
  const groupLabel=(line: typeof grouped[number])=>`${({LIDL:'Lidl',BIEDRONKA:'Biedronka'} as Record<string,string>)[line.store??defaultStore]??t('Shopping')} · ${t(({VEGETABLES:'Vegetables',FRUIT:'Fruit',MEAT_FISH:'Meat and fish',DAIRY:'Dairy',DRY:'Dry goods',OTHER:'Other items'} as Record<string,string>)[line.department]??'Other items')}`;
  const button='min-h-11 rounded-lg border border-primary/20 px-3 py-2 text-sm font-semibold disabled:opacity-40';
  const menuButton='block min-h-11 w-full rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-primary/5 disabled:opacity-40';
  const primary='min-h-11 rounded-lg bg-primary px-5 py-3 font-semibold text-white disabled:opacity-40';
  const invalidPurchase=changes.some(c=>c.quantityAccuracy!=='UNKNOWN'&&c.amount!==''&&(!Number.isFinite(Number(c.amount))||Number(c.amount)<=0))
    ||Object.values(prices).some(price=>price!==''&&(!Number.isFinite(Number(price))||Number(price)<0));
  const actualQuantity=(line:TripLine)=>line.importStatus===null?t('Not purchased'):line.purchasedAmount===null?`${t('Unknown')} ${line.purchasedUnit??''}`:shoppingQuantity(line.purchasedAmount,line.purchasedUnit,locale);
  const lineQuantity=(line:TripLine,section:ShoppingSection)=>{
    if(completeStatus)return actualQuantity(line);
    if(section==='review'||section==='basket'&&line.source==='PLAN'&&(line.needsReview||line.toBuy===null))return t('Check amount');
    if(section==='home')return t('At home');
    if(line.suggestedAmount===null&&line.toBuy===null)return t('Quantity optional');
    return shoppingQuantity(line.suggestedAmount??line.toBuy,line.unit,locale);
  };
  return <section className="min-w-0 space-y-4" aria-label={t('Shopping list')}>
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-lg font-bold">{completeStatus?t('Shopping completed'):t('{count} left',{count:displayed.trip.lines.filter(line=>line.state!=='IN_BASKET'&&(line.source!=='PLAN'||shoppingSection(line.toBuy,line.needsReview)!=='home')).length})}</h2>
      <PlannerMenu modal label={t('Shopping options')} disabled={busy||pending}>
        <button className={menuButton} onClick={()=>void run(()=>getTrip(trip.id))}>{t('Refresh')}</button>
        {!embedded&&!extraMenuItems&&trip.planId&&<Link className={menuButton} to={`/MealPlanner?plan=${trip.planId}&view=meals`}>{t('Week')}</Link>}
        {completeStatus&&trip.trip.lines.some(l=>l.state==='IN_BASKET'&&l.importStatus!=='IMPORTED')&&<button className={menuButton} onClick={()=>finish(true)}>{t('Complete skipped fridge imports')}</button>}
        {completeStatus&&trip.trip.inventoryOperationId&&<button className={menuButton} onClick={()=>void run(async()=>{const saved=await undoTripImport(trip);await refreshFridgeItems();return saved;})}>{t('Undo fridge import')}</button>}
        {extraMenuItems}
      </PlannerMenu>
    </div>
    {error&&!review&&<p role="alert" className="rounded-lg bg-amber-50 p-3">{error}</p>}
    {(syncing||syncError)&&<div role="status" className={syncError?'rounded-lg bg-amber-50 px-3 py-2 text-sm':'sr-only'}>
      {t(syncError==='conflict'?'The list changed. Your choices are kept. Retry to save them.':syncError==='rejected'?'Some changes could not be applied. Retry or discard pending changes.':syncError?'Offline. Your choices are saved on this phone.':'Saving your choices...')}
      {syncError&&<><button className="ml-2 min-h-11 underline" onClick={queue.retry}>{t('Retry')}</button><button className="ml-3 min-h-11 underline" onClick={queue.discard}>{t('Discard pending changes')}</button></>}
    </div>}
    {busy&&<p role="status">{t('Saving...')}</p>}
    {completeStatus&&trip.trip.lines.some(line=>line.importToFridge&&line.importStatus?.startsWith('SKIPPED'))&&<p role="status" className="rounded-lg bg-amber-50 p-3 text-sm">{t('Some purchases were not added to your fridge. Open shopping options to finish adding them.')}</p>}
    <ShoppingSections compact completed={completeStatus} items={grouped} sectionOf={line=>completeStatus?(line.importStatus!==null?'buy':'review'):line.state==='IN_BASKET'?'basket':line.source!=='PLAN'?'buy':shoppingSection(line.toBuy,line.needsReview)} renderItems={(lines,section)=>lines.map((line,index)=><div key={line.id}>
      {section==='buy'&&(index===0||groupLabel(line)!==groupLabel(lines[index-1]))&&<h4 className="mt-3 text-xs font-medium text-primary/60">{groupLabel(line)}</h4>}
      <article data-shopping-line={line.id} className="relative min-w-0 border-b border-primary/10 py-2">
        <label className="flex min-h-11 items-start gap-3 pr-12">
          {section!=='home'&&<input className="mt-2 h-5 w-5 shrink-0" type="checkbox" disabled={busy||completeStatus} checked={line.state==='IN_BASKET'} onChange={e=>changeLine(line,e.target.checked?'IN_BASKET':'NEEDED')}/>}
          <span className="min-w-0 break-words"><strong>{line.name}</strong>
            {!completeStatus&&section==='buy'&&line.packages!==null?<small className="block text-primary/60">{t('Packages: {count}',{count:line.packages})} · {t('Total')}: {shoppingQuantity(line.suggestedAmount??line.toBuy,line.unit,locale)}</small>:<> · {lineQuantity(line,section)}</>}
          </span>
        </label>
        {!completeStatus&&section==='review'&&line.source==='PLAN'&&<div className="flex gap-2 pl-8">
          <button className={button} disabled={busy} onClick={()=>queue.enqueue({lineId:line.id,decision:'HOME'})}>{t('I have it')}</button>
          <button className={button} disabled={busy} onClick={()=>{setStockLine(line);setStockAmount('');setStockUnit(UNIT_OPTIONS.includes(line.unit as unitType)?line.unit as unitType:'');}}>{t('Need to buy')}</button>
        </div>}
        {line.state==='UNAVAILABLE'&&<p className="text-sm text-amber-900">{t('Product unavailable')}{trip.planId&&line.slotIds.length>0&&<> · <Link className="underline" to={`/MealPlanner?plan=${trip.planId}&view=meals#meal-slot-${line.slotIds[0]}`}>{t('Find a replacement meal')}</Link></>}</p>}
        {completeStatus&&<p className="text-sm">{t('Actually purchased')}: {actualQuantity(line)}</p>}
        <details className="pl-8"><summary aria-label={`${t('Product options')}: ${line.name}`} className="absolute right-0 top-2 flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-center rounded-lg text-xl text-primary/65 [&::-webkit-details-marker]:hidden">⋯</summary>
          <p className="text-sm">{t(line.source==='PLAN'?'From meal plan':'Additional item')} · {t('Needed')}: {line.needed??t('Unknown')} {line.unit} · {t('From home')}: {line.fromHome} {line.unit}</p><p className="text-sm">{t('To buy')}: {line.toBuy??t('Unknown')} {line.unit}</p>
          {line.packages!=null&&line.toBuy!=null&&<p className="text-sm">{t('Package surplus')}: {Math.max(0,Math.round(((line.purchasedAmount??line.suggestedAmount??0)-line.toBuy)*1000)/1000)} {line.unit}</p>}
          {!completeStatus&&line.source==='PLAN'&&section!=='review'&&<button className={button} disabled={busy} onClick={()=>queue.enqueue({lineId:line.id,decision:'CHECK'})}>{t('Check amount')}</button>}
          {completeStatus?<p className="text-sm">{t(line.importStatus==='IMPORTED'?'Added to fridge':line.importStatus==='UNDONE'?'Import undone':line.importStatus?.startsWith('SKIPPED')?'Import skipped — check amount and unit':'Not imported')}</p>:section!=='home'&&<button className={`${button} mt-2`} disabled={busy} onClick={()=>changeLine(line,line.state==='UNAVAILABLE'?'NEEDED':'UNAVAILABLE')}>{t(line.state==='UNAVAILABLE'?'Still need to buy':'Product unavailable')}</button>}
        </details>
      </article>
    </div>)} />
    {!completeStatus&&!review&&!addOpen&&!stockLine&&<ShoppingActionBar disabled={busy||pending} addDisabled={busy||pending} onAdd={()=>setAddOpen(true)} onFinish={()=>{setUndo(null);finish();}}/>}
    {undo&&!review&&!addOpen&&!stockLine&&<div className="shopping-undo mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl bg-primary px-4 py-2 text-sm text-white" role="status">
      <span className="min-w-0 truncate">{undo.name}</span><button className="min-h-11 font-semibold underline" onClick={()=>{queue.enqueue(undo.edit);setUndo(null);}}>{t('Undo')}</button>
      <button className="min-h-11 min-w-11" aria-label={t('Close')} onClick={()=>setUndo(null)}>×</button>
    </div>}
    <PlannerDialog sheet open={addOpen} title={t('Additional product')} onClose={()=>{if(!busy)setAddOpen(false);}}>
      <form id="shopping-add-item" className="space-y-2" onSubmit={e=>{e.preventDefault();void run(async()=>{const saved=await addTripLine(trip,name,amount?Number(amount):null,unit||null);setName('');setAmount('');setAddOpen(false);return saved;});}}>
        <div className="flex items-end gap-2"><label className="min-w-0 flex-1 text-sm">{t('Additional product')}<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)} className="mt-1 w-full rounded border p-3"/></label><button className={button} disabled={busy||pending}>{t('Add')}</button></div>
        <details><summary className="min-h-11 cursor-pointer py-2 text-sm text-primary/65">{t('Quantity (optional)')}</summary><div className="grid grid-cols-2 gap-3">
          <label>{t('Amount')}<input type="number" min="0.001" step="any" value={amount} onChange={e=>setAmount(e.target.value)} className="w-full min-w-0 rounded border p-3"/></label>
          <label>{t('Unit')}<select value={unit} onChange={e=>setUnit(e.target.value as unitType)} className="w-full min-w-0 rounded border p-3">{UNIT_OPTIONS.map(u=><option key={u} value={u}>{u||t('Unknown')}</option>)}</select></label>
        </div></details>
      </form>
    </PlannerDialog>
    <PlannerDialog sheet open={stockLine!==null} title={t('How much do you need to buy?')} onClose={()=>setStockLine(null)}>
      <p className="mb-3 font-semibold">{stockLine?.name}</p>
      <p className="mb-3 text-sm text-primary/65">{t('This decision updates only this shopping list. Your fridge quantities stay unchanged.')}</p>
      <form onSubmit={event=>{event.preventDefault();if(!stockLine||!Number.isFinite(Number(stockAmount))||Number(stockAmount)<=0||!stockUnit)return;queue.enqueue({lineId:stockLine.id,decision:'BUY',amount:Number(stockAmount),unit:stockUnit});setStockLine(null);}} className="space-y-3">
        <label className="block">{t('Amount')}<input required type="number" inputMode="decimal" min="0.001" step="any" value={stockAmount} onChange={event=>setStockAmount(event.target.value)} className="mt-1 min-h-12 w-full rounded border p-3"/></label>
        <label className="block">{t('Unit')}<select required disabled={Boolean(stockLine?.unit)} value={stockUnit} onChange={event=>setStockUnit(event.target.value as unitType)} className="mt-1 min-h-12 w-full rounded border p-3">{UNIT_OPTIONS.map(unit=><option key={unit} value={unit}>{unit==='pcs'&&locale==='pl'?'szt.':unit||t('Choose unit')}</option>)}</select></label>
        <button className={`${primary} w-full`} disabled={!stockUnit||!Number.isFinite(Number(stockAmount))||Number(stockAmount)<=0}>{t('Add to buy')}</button>
      </form>
    </PlannerDialog>
    <PlannerDialog sheet open={review} title={t('Confirm actual purchases')} onClose={()=>{if(!busy)setReview(false);}} footer={<button className={primary} disabled={busy||invalidPurchase} onClick={complete}>{t(busy?'Saving...':'Confirm purchases')}</button>}>
      <p className="mb-4 text-sm">{t('Check your purchases. Select the food to add to your fridge.')}</p>
      {!changes.length&&<p className="mb-3">{t('No products checked. Unbought items will remain needed.')}</p>}
      <fieldset disabled={busy} className="min-w-0">{changes.map(c=><div key={c.key} className="border-b border-primary/10 py-3">
        <p className="font-semibold">{c.name} · {c.quantityAccuracy==='UNKNOWN'||!c.amount?t('Check amount'):c.amount} {c.unit}</p>
        <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={c.selected} onChange={e=>setChanges(all=>all.map(item=>item.key===c.key?{...item,selected:e.target.checked}:item))}/>{t('Add to fridge')}</label>
        <details><summary className="min-h-11 cursor-pointer py-2 text-sm underline">{t('Edit purchase')}</summary>
          <div className="grid grid-cols-2 gap-3">
            <label>{t('Amount')}<input type="number" min="0.001" step="any" value={c.amount} onChange={e=>setChanges(all=>all.map(item=>item.key===c.key?{...item,amount:e.target.value,quantityAccuracy:e.target.value?'EXACT':'UNKNOWN'}:item))} className="w-full min-w-0 rounded border p-2"/></label>
            <label>{t('Unit')}<select value={c.unit} onChange={e=>setChanges(all=>all.map(item=>item.key===c.key?{...item,unit:e.target.value as unitType}:item))} className="w-full rounded border p-2">{UNIT_OPTIONS.map(u=><option key={u} value={u}>{u||t('Unknown')}</option>)}</select></label>
            <label className="col-span-2">{t('Actual price (optional)')}<input type="number" min={0} step="0.01" value={prices[c.key]??''} onChange={e=>setPrices(all=>({...all,[c.key]:e.target.value}))} className="ml-2 w-24 rounded border p-2"/></label>
          </div>
        </details>
      </div>)}</fieldset>
      {invalidPurchase&&<p role="alert" className="mt-3 text-red-700">{t('Check purchase quantities and prices.')}</p>}
      {error&&<p role="alert">{error}</p>}
    </PlannerDialog>
  </section>;
}
