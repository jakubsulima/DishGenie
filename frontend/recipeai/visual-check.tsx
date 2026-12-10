import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import './src/index.css';
import './src/App.css';
import {LanguageProvider} from './src/context/languageContext';
import PortionManager from './src/components/PortionManager';
import MealPlanningStatus from './src/components/MealPlanningStatus';
import PlanShoppingGroups from './src/components/PlanShoppingGroups';
import CookingConfirmation from './src/components/CookingConfirmation';
import type {MealPlan, GenerationProgress} from './src/lib/mealPlans';
import type {CookingBatch} from './src/lib/weekCycle';
const recipe={name:'Pieczona cukinia z dynią i sosem czosnkowym',description:'Podgląd testowy',timeToPrepare:'35 minut',servings:2,ingredients:[{name:'cukinia',amount:400,unit:'g'}],instructions:['Upiecz warzywa.']};
const slot={id:'visual-slot',date:'2026-11-13',mealType:'DINNER' as const,servings:2,locked:false,skipped:false,recipe,generationId:null,generationStatus:null,generationStartedAt:null};
const batch:CookingBatch={id:'visual-batch',recipe,cookingDate:slot.date,portions:4,status:'COOKED',allocations:[{slotId:slot.id,portions:2,eatenPortions:0,status:'PLANNED'}],inventoryOperationId:null,inventoryReview:false,storage:'STORED'};
const plan:MealPlan={id:'visual-plan',version:1,createdAt:'2026-11-13T12:00:00Z',plan:{schemaVersion:4,status:'DRAFT',settings:{requestId:'visual',startDate:slot.date,dayCount:1,servings:2,mealTypes:['DINNER'],stores:['LIDL'],budget:null,locale:'pl',maxMinutes:45},slots:[slot],cycle:{exceptions:[],priorityFridgeIds:[],inventoryReview:false,batches:[batch]},shopping:{calculatedAt:'',checkedKeys:[],items:[{key:'buy',name:'Cukinia',amount:400,unit:'g',usedFromFridge:0,needsReview:false,slotIds:[slot.id]},{key:'review',name:'Oliwa z oliwek',amount:null,unit:'ml',usedFromFridge:0,needsReview:true,slotIds:[slot.id]},{key:'home',name:'Sól',amount:0,unit:'g',usedFromFridge:4,needsReview:false,slotIds:[slot.id]}]}}};
function VisualCheck(){
 const [panel,setPanel]=useState(''),[status,setStatus]=useState<GenerationProgress['status']>('RUNNING');
 const [partial,setPartial]=useState(false);
 const button='min-h-11 rounded-lg border border-primary/20 px-3 py-2 text-sm font-semibold';
 const close=()=>setPanel('');
 return <><header className="sticky top-0 z-50 flex h-18 items-center bg-primary px-4 font-bold text-white">Podgląd testowy jadłospisu</header><main className="planner mx-auto max-w-4xl space-y-5 px-4 py-5 text-primary">
 <div className="flex flex-wrap gap-2">{(['QUEUED','RUNNING','CANCELLED','FAILED'] as const).map(value=><button className={button} key={value} onClick={()=>setStatus(value)}>{value}</button>)}</div>
 <MealPlanningStatus job={{id:'visual-job',planId:plan.id,status,completed:4,total:14,error:status==='FAILED'?'AI_LIMIT_REACHED':null}} planned={4} remaining={10} busy={false} onResume={()=>setStatus('RUNNING')} onStop={()=>setStatus('CANCELLED')}/>
 <div className="flex flex-wrap gap-2"><button className={button} onClick={()=>setPanel('portions')}>Porcje — ugotowane danie</button><button className={button} onClick={()=>{setPartial(true);setPanel('portions')}}>Porcje — część zjedzona</button><button className={button} onClick={()=>setPanel('cooking')}>Podgląd gotowania</button></div>
 <PlanShoppingGroups plan={plan} disabled={false} readOnly/>
 {panel==='portions'&&<PortionManager key={String(partial)} slot={slot} batch={partial?{...batch,allocations:[{...batch.allocations[0],eatenPortions:1}]}:batch} busy={false} error="" onClose={close} onStorage={close} onRelease={close} onUndo={close}/>}
 {panel==='cooking'&&<CookingConfirmation plan={plan} preview={{batchId:batch.id,version:1,inventoryFingerprint:'visual',portions:4,allocations:batch.allocations,changes:[{name:'cukinia',amount:400,unit:'g',fridgeItemId:1}],uncovered:{calculatedAt:'',checkedKeys:[],items:[]}}} busy={false} error="" onClose={close} onUpdatePortions={()=>{}} onConfirm={close}/>}
 </main></>;
}
createRoot(document.getElementById('root')!).render(<LanguageProvider initialLocale="pl"><VisualCheck/></LanguageProvider>);
