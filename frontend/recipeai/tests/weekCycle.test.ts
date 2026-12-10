import {beforeEach,describe,expect,test,vi} from 'vitest';
import {apiClient} from '../src/lib/hooks';
import {cycleMutation,durableIntent,replayPendingTrip,startCycle,previewChange,cookBatch,eatPortions, type CookPreview} from '../src/lib/weekCycle';
import {cancelWeekGeneration, type MealPlan} from '../src/lib/mealPlans';
vi.mock('../src/lib/hooks',()=>({apiClient:vi.fn()}));
beforeEach(()=>{localStorage.clear();vi.clearAllMocks();});
const plan: MealPlan = {id:'plan',version:2,createdAt:'2026-11-12T10:00:00Z',plan:{schemaVersion:4,status:'DRAFT',settings:{requestId:'plan',startDate:'2026-11-12',dayCount:7,servings:2,mealTypes:['LUNCH'],stores:['LIDL'],budget:null,locale:'pl',maxMinutes:45},slots:[],shopping:null}};
describe('weekly planner API contracts',()=>{
  test.each([3,4])('stops generation using the API matching schema %i',async schemaVersion=>{
    const current={...plan,plan:{...plan.plan,schemaVersion}};
    await cancelWeekGeneration(current,'job');
    expect(apiClient).toHaveBeenCalledWith(`v${schemaVersion}/meal-plans/plan/generations/job/cancel`,true,{});
  });
  test('automatic replacement allows enough time for AI and retries the same intent after a timeout',async()=>{
    vi.mocked(apiClient).mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce({id:'preview'});
    await expect(previewChange(plan,{action:'RECIPE',slotId:'slot'})).rejects.toThrow('timeout');
    const sent=vi.mocked(apiClient).mock.calls[0][2];
    await previewChange(plan,{action:'RECIPE',slotId:'slot'});
    expect(apiClient).toHaveBeenLastCalledWith('v4/meal-plans/plan/change-previews',true,sent,{timeoutMs:240_000});
  });
});
describe('durable cycle intents',()=>{
  test('cooking retries keep the original preview and stock choice after a lost response',async()=>{
    const preview:CookPreview={batchId:'batch',version:2,inventoryFingerprint:'reviewed-stock',portions:4,changes:[],allocations:[],uncovered:{calculatedAt:'',items:[],checkedKeys:[]}};
    vi.mocked(apiClient).mockRejectedValueOnce(new Error('response lost')).mockResolvedValueOnce({...plan,version:3});
    await expect(cookBatch(plan,preview,true)).rejects.toThrow('response lost');
    const sent=vi.mocked(apiClient).mock.calls[0][2];
    await cookBatch({...plan,version:99},{...preview,version:99,portions:8,inventoryFingerprint:'different-stock'},false);
    expect(apiClient).toHaveBeenLastCalledWith('v4/meal-plans/plan/batches/batch/cook',true,sent,{});
    expect(sent).toMatchObject({version:2,portions:4,inventoryFingerprint:'reviewed-stock',updateInventory:true});
  });
  test('eating marks only the remaining portions and never records another cooking',async()=>{
    const recipe={name:'Rice',description:'',timeToPrepare:'20 min',servings:2,ingredients:[],instructions:[]};
    const slot={id:'slot',date:'2026-11-13',mealType:'LUNCH' as const,servings:2,recipe,locked:false,skipped:false,generationId:null,generationStatus:null,generationStartedAt:null};
    const current:MealPlan={...plan,plan:{...plan.plan,slots:[slot],cycle:{exceptions:[],priorityFridgeIds:[],inventoryReview:false,batches:[{id:'batch',recipe,cookingDate:slot.date,portions:2,status:'COOKED',allocations:[{slotId:'slot',portions:2,eatenPortions:1,status:'PLANNED'}],inventoryOperationId:'existing-cook',inventoryReview:false,storage:null}]}}};
    vi.mocked(apiClient).mockResolvedValueOnce({...current,version:3});
    await eatPortions(current,slot);
    expect(apiClient).toHaveBeenCalledExactlyOnceWith('v4/meal-plans/plan/allocations/slot/eat',true,expect.objectContaining({version:2,portions:1}),{});
  });
  test('timeout and reload reuse the original ID and version until acknowledged',async()=>{
    vi.mocked(apiClient).mockRejectedValueOnce(new Error('response lost'));
    await expect(cycleMutation('cook:p:b','v4/cook',{version:3,portions:4})).rejects.toThrow();
    const sent=vi.mocked(apiClient).mock.calls[0][2];
    vi.mocked(apiClient).mockResolvedValueOnce({version:4});
    await expect(cycleMutation('cook:p:b','v4/cook',{version:99,portions:8})).resolves.toEqual({version:4});
    expect(vi.mocked(apiClient).mock.calls[1][2]).toEqual(sent);
    expect(durableIntent('cook:p:b',{}).requestId).not.toBe((sent as {requestId:string}).requestId);
  });
  test('pending visit state is replayed after reconnect with the saved body',async()=>{
    vi.mocked(apiClient).mockRejectedValueOnce(new Error('offline'));
    await expect(cycleMutation('line:t:l','v4/shopping-trips/t/lines/l',{version:2,state:'IN_BASKET'})).rejects.toThrow();
    const body=vi.mocked(apiClient).mock.calls[0][2];vi.mocked(apiClient).mockResolvedValueOnce({id:'t',version:3});
    expect(await replayPendingTrip('foreign-trip')).toBeNull();
    await expect(replayPendingTrip('t')).resolves.toEqual({id:'t',version:3});expect(vi.mocked(apiClient).mock.calls[1][2]).toEqual(body);
    expect(await replayPendingTrip('t')).toBeNull();
  });
  test('version conflict discards the failed command before a fresh preview',async()=>{
    vi.mocked(apiClient).mockRejectedValueOnce(Object.assign(new Error('changed'),{status:409}));
    await expect(cycleMutation('apply:p','v4/apply',{version:2})).rejects.toThrow();
    const old=vi.mocked(apiClient).mock.calls[0][2] as {requestId:string};
    expect(durableIntent('apply:p',{}).requestId).not.toBe(old.requestId);
  });
  test('weekly fields are separated from permanent preferences in the API contract',async()=>{
    vi.mocked(apiClient).mockResolvedValueOnce({view:{id:'p'},generationId:'j'});
    await startCycle({requestId:'p',startDate:'2026-11-09',dayCount:7,servings:2,mealTypes:['LUNCH'],stores:['LIDL'],budget:null,locale:'pl',maxMinutes:45,planningMode:'PRACTICAL',weekExceptions:[{date:'2026-11-11',mealType:'LUNCH',skipped:true,maxMinutes:null}],priorityFridgeIds:[8]});
    const body=vi.mocked(apiClient).mock.calls[0][2] as {settings:Record<string,unknown>;exceptions:unknown[];priorityFridgeIds:number[]};
    expect(body.settings).not.toHaveProperty('weekExceptions');expect(body.settings).not.toHaveProperty('priorityFridgeIds');expect(body.exceptions).toHaveLength(1);expect(body.priorityFridgeIds).toEqual([8]);
  });
});

describe('local meal dates',()=>{
  test('Warsaw midnight and DST remain calendar days',async()=>{
    const oldTimezone=process.env.TZ;process.env.TZ='Europe/Warsaw';vi.useFakeTimers();
    try {
      const {localDateInput}=await import('../src/lib/mealPlans');
      vi.setSystemTime(new Date('2026-03-28T23:30:00Z'));expect(localDateInput()).toBe('2026-03-29');expect(localDateInput(1)).toBe('2026-03-30');
      vi.setSystemTime(new Date('2026-10-24T22:30:00Z'));expect(localDateInput()).toBe('2026-10-25');expect(localDateInput(1)).toBe('2026-10-26');
    } finally {vi.useRealTimers();process.env.TZ=oldTimezone;}
  });
});
