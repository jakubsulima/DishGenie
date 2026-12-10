import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useLanguage } from '../context/languageContext';
import { useFridge } from '../context/fridgeContext';
import { changePlanSlot, isSlotGenerating, type GenerationProgress, type MealPlan, type PlanSlot } from '../lib/mealPlans';
import { applyChange, assignReadyPortions, cycleResources, type CycleResources, cookingPreview, cookBatch, eatPortions, planBatches, previewChange, undoCooking, type BatchChange, type ChangePreview, type CookPreview } from '../lib/weekCycle';
import { cycleError } from '../lib/cycleErrors';
import { captureEvent } from '../lib/posthog';
import CookingConfirmation from "./CookingConfirmation";
import PortionManager from "./PortionManager";
import MealPlanningStatus from "./MealPlanningStatus";
import PlannerDialog from './PlannerDialog';
import MealPlanSlotCard from './MealPlanSlotCard';
import PlannerWeek from './PlannerWeek';
import MealChangeSummary from './MealChangeSummary';
import PlanChecklistAction from './PlanChecklistAction';

export default function WeekCycleWorkspace({plan,onSaved,onGenerate,onResume,onStop,job,generationError,busy,onNextWeek,onDraftChange,onBusyChange,archived=false}:{archived?:boolean;plan:MealPlan;onSaved:(p:MealPlan)=>void;onGenerate:(id:string)=>void;onResume:()=>void;onStop:()=>void;job?:GenerationProgress|null;generationError?:string;busy:boolean;onNextWeek:()=>void;onDraftChange:(slotId:string,dirty:boolean)=>void;onBusyChange:(busy:boolean)=>void}) {
  const {t,locale}=useLanguage();const {refreshFridgeItems}=useFridge();
  const location=useLocation();
  const [resources,setResources]=useState<CycleResources|null>(null);
  const [error,setError]=useState('');const [saving,setSaving]=useState(false);
  const [previewChangeInput,setPreviewChangeInput]=useState<BatchChange|null>(null);
  const [preview,setPreview]=useState<ChangePreview|null>(null);const [cook,setCook]=useState<CookPreview|null>(null);
  const [choose,setChoose]=useState<{slot:PlanSlot;action:'SHARE'|'MOVE'}|null>(null);const [target,setTarget]=useState('');const [replaceOccupied,setReplaceOccupied]=useState(false);
  const [portionSlotId,setPortionSlotId]=useState<string|null>(null);
  const portionSlot=plan.plan.slots.find(slot=>slot.id===portionSlotId);
  const portionBatch=planBatches(plan).find(batch=>batch.allocations.some(a=>a.slotId===portionSlotId&&a.status!=='SKIPPED'));
  const canManage=portionBatch?.status==='COOKED'&&portionBatch.allocations.find(a=>a.slotId===portionSlotId)?.status!=='EATEN';
  const mounted=useRef(true);const working=useRef(false);const epoch=useRef(0);const currentId=useRef(plan.id);currentId.current=plan.id;
  const revisionBusyChanged=useCallback((_:string,active:boolean)=>onBusyChange(active),[onBusyChange]);
  const batches=planBatches(plan);
  const jobRunning=job?.status==='QUEUED'||job?.status==='RUNNING';
  const disabled=busy||saving||jobRunning||plan.plan.slots.some(isSlotGenerating);
  const targetSlots=choose?plan.plan.slots.filter(slot=>{
    if(slot.id===choose.slot.id||slot.locked)return false;
    if(choose.action==='MOVE')return !slot.recipe||slot.skipped;
    const source=batches.find(batch=>batch.allocations.some(a=>a.slotId===choose.slot.id&&a.status!=='SKIPPED'));
    if(!source||slot.date<source.cookingDate||source.allocations.some(a=>a.slotId===slot.id))return false;
    if(!slot.recipe||slot.skipped)return true;
    const existing=batches.find(batch=>batch.allocations.some(a=>a.slotId===slot.id&&a.status!=='SKIPPED'));
    return replaceOccupied&&existing?.status==='PLANNED'&&existing.allocations.length===1;
  }):[];
  const button='min-h-11 rounded-lg border border-primary/20 px-3 py-2 text-sm font-semibold disabled:opacity-40';
  const menuButton='block min-h-11 w-full rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-primary/5 disabled:opacity-40';
  const dateLabel=(date:string)=>new Date(`${date}T12:00:00`).toLocaleDateString(locale,{weekday:'long',day:'numeric',month:'long'});
  const primary='min-h-11 rounded-lg bg-primary px-5 py-3 font-semibold text-white disabled:opacity-40';
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(()=>{
    let ignore=false;
    void cycleResources(plan.id).then(value=>{if(!ignore)setResources(value);}).catch(()=>{if(!ignore)setError(t('Could not load the latest data. Refresh before confirming.'));});
    return()=>{ignore=true;};
  },[plan,t]);
  const run=async<T,>(operation:()=>Promise<T>,apply:(result:T)=>void)=>{
    if(working.current)return;working.current=true;setSaving(true);onBusyChange(true);setError('');const e=++epoch.current;const id=plan.id;
    try{const result=await operation();if(mounted.current&&currentId.current===id&&e===epoch.current)apply(result);}
    catch(error){if(mounted.current&&currentId.current===id)setError(cycleError(error,t));}
    finally{working.current=false;if(mounted.current){setSaving(false);onBusyChange(false);}}
  };
  const showPreview=(change:BatchChange)=>void run(()=>previewChange(plan,change),result=>{setPreviewChangeInput(change);setChoose(null);setPortionSlotId(null);setPreview(result);captureEvent('post_shopping_change_previewed',{operation:change.action,affectedSlotCount:result.affectedSlots.length});});
  const displayed=plan.plan.slots;
  const remaining=plan.plan.slots.filter(s=>!s.skipped&&!s.recipe).length;
  const planned=plan.plan.slots.filter(s=>!s.skipped&&s.recipe).length;
  return <div className="space-y-4">
    {error&&!cook&&!choose&&!preview&&!portionSlotId&&<p className="rounded-lg bg-amber-50 p-3" role="alert">{error}</p>}
    <MealPlanningStatus job={job} failure={generationError} planned={planned} remaining={remaining} singleMealRunning={displayed.some(isSlotGenerating)} busy={busy||saving} allowResume onResume={onResume} onStop={onStop}/>
    <div>
      {!displayed.length&&<p>{t('No meals for this day. Open the week to choose another day.')}</p>}
      <PlannerWeek planId={plan.id} slots={displayed} visible focusSlotId={location.hash.startsWith('#meal-slot-')?location.hash.slice('#meal-slot-'.length):undefined} renderSlot={slot=>{
        const batch=batches.find(b=>b.allocations.some(a=>a.slotId===slot.id&&a.status!=='SKIPPED'));const allocation=batch?.allocations.find(a=>a.slotId===slot.id);
        const isCooked=batch?.status==='COOKED';
        const isEaten=allocation?.status==='EATEN';
        const cookingAction=(close?:()=>void)=>{
          if(!batch||slot.skipped||isEaten||batch.storage==='DISCARDED')return null;
          if(isCooked)return <button className={close?primary:menuButton} disabled={disabled} onClick={()=>{close?.();void run(()=>eatPortions(plan,slot),onSaved);}}>{t('Mark portions eaten')}</button>;
          if(batch.cookingDate!==slot.date)return null;
          return <button className={close?primary:menuButton} disabled={disabled} onClick={()=>{close?.();void run(()=>cookingPreview(plan,batch.id),setCook);}}>{t('Mark as cooked')}</button>;
        };
        return <MealPlanSlotCard archived={archived} key={slot.id} slot={slot} plan={plan} cooked={isCooked} onApplied={onSaved} onDraftChange={onDraftChange} onBusyChange={revisionBusyChanged} recipePortions={batch?.cookingDate===slot.date?batch.portions:slot.servings} busy={disabled||isCooked}
            status={batch&&(isCooked||batch.cookingDate!==slot.date||batch.portions!==slot.servings)?<p className="mt-2 text-sm text-primary/65">{isEaten?t('Eaten'):isCooked?`${t(batch.storage==='FROZEN'?'Frozen':batch.storage==='DISCARDED'?'Discarded':'Ready portions')} · ${t('{count} servings',{count:Math.max(0,(allocation?.portions??slot.servings)-(allocation?.eatenPortions??0))})}`:batch.cookingDate!==slot.date?t('Portions from {date}',{date:dateLabel(batch.cookingDate)}):t('Cook {count} portions',{count:batch.portions})}</p>:undefined}
            recipeActions={close=>cookingAction(close)}
            extraMenuItems={!isEaten&&<>
              {(!slot.recipe||slot.skipped)&&resources?.readyPortions.filter(b=>b.unallocated>0).map(ready=><button key={`${ready.planId}:${ready.batchId}`} disabled={disabled} className={menuButton} onClick={()=>void run(()=>assignReadyPortions(plan,ready,slot.id,Math.min(slot.servings,ready.unallocated)),onSaved)}>{t('Use ready portions')}: {ready.name} · {Math.min(slot.servings,ready.unallocated)} {t('servings')}</button>)}
              {cookingAction()}
              {isCooked&&!isEaten&&<button className={menuButton} disabled={disabled} onClick={()=>{setError('');setPortionSlotId(slot.id);}}>{t('Manage portions')}</button>}
            </>}
            planningMenuItems={slot.recipe&&!slot.skipped&&!isCooked&&<>
                <button className={menuButton} disabled={disabled||slot.locked} onClick={()=>{setTarget('');setReplaceOccupied(false);setChoose({slot,action:'SHARE'});}}>{t('Cook for two days')}</button>
                {!(batch&&batch.allocations.length>1&&batch.cookingDate===slot.date)&&<button className={menuButton} disabled={disabled||slot.locked} onClick={()=>{setTarget('');setChoose({slot,action:'MOVE'});}}>{t('Move meal')}</button>}
            </>}
            onGenerate={()=>slot.recipe?showPreview({action:'RECIPE',slotId:slot.id}):onGenerate(slot.id)} onChange={(action,portions)=>{
              if(action==='SKIP'||action==='SERVINGS')showPreview({action,slotId:slot.id,portions});else void run(()=>changePlanSlot(plan,slot.id,action,portions),onSaved);
            }}/>;
      }} />
      <div className="mt-6 flex flex-wrap items-center gap-3">
        {planned>0&&<PlanChecklistAction plan={plan} disabled={disabled} />}
        <button className={button} disabled={disabled} onClick={onNextWeek}>{t('Plan next week')}</button>
      </div>
    </div>
    {portionSlot&&portionBatch&&canManage&&<PortionManager key={portionBatch.id} slot={portionSlot} batch={portionBatch} busy={disabled} error={error}
      onClose={()=>setPortionSlotId(null)} onStorage={storage=>showPreview({action:'STORE',slotId:portionSlot.id,storage})}
      onRelease={()=>showPreview({action:'RELEASE',slotId:portionSlot.id})}
      onUndo={()=>void run(()=>undoCooking(plan,portionBatch.id),saved=>{setPortionSlotId(null);onSaved(saved);void refreshFridgeItems();})}/>}
    <PlannerDialog open={choose!==null} title={t(choose?.action==='MOVE'?'Move meal':'Cook for two days')} onClose={()=>setChoose(null)}>
      <label>{t('Target meal')}<select disabled={disabled||!targetSlots.length} className="mt-2 w-full rounded border p-3" value={target} onChange={e=>setTarget(e.target.value)}><option value="">{t('Choose a meal')}</option>{targetSlots.map(s=><option key={s.id} value={s.id}>{dateLabel(s.date)} · {t(s.mealType==='BREAKFAST'?'Breakfast':s.mealType==='LUNCH'?'Lunch':'Dinner')} · {s.recipe?.name??t('Empty')}</option>)}</select></label>
      {choose?.action==='SHARE'&&<label className="mt-3 flex min-h-11 items-center gap-2"><input type="checkbox" disabled={disabled} checked={replaceOccupied} onChange={e=>{setReplaceOccupied(e.target.checked);setTarget('');}}/>{t('Replace an occupied meal (shown in preview)')}</label>}
      {choose&&!targetSlots.length&&<p className="mt-3 text-sm">{t('No eligible meals. Choose another meal or free a slot first.')}</p>}
      {error&&<p role="alert">{error}</p>}<button className={`${primary} mt-3`} disabled={disabled||!targetSlots.some(slot=>slot.id===target)} onClick={()=>choose&&showPreview({action:choose.action,slotId:choose.slot.id,targetSlotId:target,replaceOccupied})}>{t('Preview change')}</button>
    </PlannerDialog>
    <PlannerDialog recipeScreen={previewChangeInput?.action!=='STORE'&&previewChangeInput?.action!=='RELEASE'} footer={preview ? <button className={`${primary} mt-3`} disabled={disabled} onClick={()=>preview&&void run(()=>applyChange(plan,preview.id),saved=>{setPreview(null);onSaved(saved);captureEvent('post_shopping_change_applied',{affectedSlotCount:preview.affectedSlots.length});})}>{t('Apply change')}</button> : undefined} sheet={previewChangeInput?.action==='STORE'||previewChangeInput?.action==='RELEASE'} open={preview!==null} title={t(previewChangeInput?.action==='STORE'||previewChangeInput?.action==='RELEASE'?'Confirm portion change':'Change and shopping impact')} onClose={()=>{if(!disabled)setPreview(null);}}>
      {preview&&(previewChangeInput?.action==='STORE'||previewChangeInput?.action==='RELEASE')?<div className="space-y-3">
        <p className="font-semibold">{plan.plan.slots.find(slot=>slot.id===previewChangeInput.slotId)?.recipe?.name}</p>
        {previewChangeInput.action==='STORE'?<>
          <p>{t('Storage')}: <strong>{t(({STORED:'Stored',FROZEN:'Frozen',DISCARDED:'Discarded'} as Record<string,string>)[previewChangeInput.storage??'']??'Unknown')}</strong></p>
          <p className="text-sm text-primary/65">{t('Storage changes apply to the whole cooked dish.')}</p>
        </>:<p className="text-sm">{t('This meal becomes empty. Its cooked portions stay available for another meal.')}</p>}
      </div>:preview&&<MealChangeSummary plan={plan} preview={preview}/>}
      {previewChangeInput?.action==='SKIP'&&<details><summary className="min-h-11 cursor-pointer py-2">{t('Portion options')}</summary><label className="flex min-h-11 items-center gap-2"><input type="checkbox" disabled={disabled} checked={previewChangeInput.keepExtra??false} onChange={e=>showPreview({...previewChangeInput,keepExtra:e.target.checked})}/>{t('Keep extra portions when skipping a meal')}</label></details>}
      {error&&<p role="alert">{error}</p>}
    </PlannerDialog>
    {cook&&<CookingConfirmation key={cook.batchId} plan={plan} preview={cook} busy={disabled} error={error} onClose={()=>setCook(null)}
      onUpdatePortions={count=>void run(()=>cookingPreview(plan,cook.batchId,count),setCook)}
      onConfirm={updateStock=>void run(()=>cookBatch(plan,cook,updateStock),saved=>{setCook(null);onSaved(saved);void refreshFridgeItems();captureEvent('cooking_batch_recorded',{portions:cook.portions,inventoryUpdated:updateStock});})}/>}

  </div>;
}
