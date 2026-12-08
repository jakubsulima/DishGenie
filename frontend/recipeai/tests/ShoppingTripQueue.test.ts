import { beforeEach, expect, test, vi } from 'vitest';
import { apiClient } from '../src/lib/hooks';
import { ShoppingTripQueue, applyTripEdits, cachedShoppingTrips } from '../src/lib/shoppingTripQueue';
import { shoppingQuantity } from '../src/lib/shoppingQuantity';
import type { ShoppingTrip } from '../src/lib/weekCycle';
vi.mock('../src/lib/hooks', () => ({ apiClient: vi.fn() }));
const trip: ShoppingTrip = { id:'trip', planId:'plan', version:1, status:'IN_PROGRESS', createdAt:'2026-11-14T10:00:00Z', trip:{ completedAt:null, inventoryOperationId:null, lines:['rice','oil'].map(id=>({id,source:'PLAN',manualItemId:null,requirementKey:id,name:id,needed:300,fromHome:0,toBuy:300,unit:'g',needsReview:false,slotIds:[],state:'NEEDED',purchasedAmount:null,purchasedUnit:null,importToFridge:false,importStatus:null,actualPrice:null,suggestedAmount:300,department:'OTHER',store:null,packages:null})) }};
beforeEach(()=>{localStorage.clear();vi.resetAllMocks();});
test('fast choices are shown immediately, sent serially and use the acknowledged version',async()=>{
 const queue=new ShoppingTripQueue('7',trip);let finish:(value:ShoppingTrip)=>void=()=>{};
 vi.mocked(apiClient).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockResolvedValueOnce({...trip,version:3});
 queue.enqueue({lineId:'rice',state:'IN_BASKET'});queue.enqueue({lineId:'oil',state:'IN_BASKET'});
 expect(apiClient).toHaveBeenCalledTimes(1);
 expect(applyTripEdits(queue.getSnapshot().trip,queue.getSnapshot().edits).trip.lines.every(line=>line.state==='IN_BASKET')).toBe(true);
 finish({...trip,version:2});
 await vi.waitFor(()=>expect(queue.getSnapshot().edits).toHaveLength(0));
 expect(vi.mocked(apiClient).mock.calls[1][2]).toMatchObject({version:2,state:'IN_BASKET'});
});
test('a lost response survives reload and retries its original identity and version',async()=>{
 vi.mocked(apiClient).mockRejectedValueOnce(new Error('response lost'));
 const queue=new ShoppingTripQueue('7',trip);queue.enqueue({lineId:'rice',state:'IN_BASKET'});
 await vi.waitFor(()=>expect(queue.getSnapshot().error).toBe('offline'));
 const original=vi.mocked(apiClient).mock.calls[0][2];
 vi.mocked(apiClient).mockResolvedValueOnce({...trip,version:2});
 const restored=new ShoppingTripQueue('7',trip);await restored.flush();
 expect(vi.mocked(apiClient).mock.calls[1][2]).toEqual(original);expect(restored.getSnapshot().edits).toHaveLength(0);
 expect(cachedShoppingTrips('8')).toHaveLength(0);expect(cachedShoppingTrips('7')[0].version).toBe(2);
});
test('offline changes made by two open tabs survive reopening and sync in order', async () => {
  const first = new ShoppingTripQueue('7', trip);
  const second = new ShoppingTripQueue('7', trip);
  const send = vi.mocked(apiClient);
  send.mockRejectedValue(new Error('offline'));

  first.enqueue({ lineId: 'rice', state: 'IN_BASKET' });
  await vi.waitFor(() => expect(first.getSnapshot().error).toBe('offline'));
  const original = send.mock.calls[0][2];
  second.enqueue({ lineId: 'oil', state: 'IN_BASKET' });
  await vi.waitFor(() => expect(second.getSnapshot().error).toBe('offline'));

  const restored = new ShoppingTripQueue('7', trip);
  expect(restored.getSnapshot().edits.map(edit => edit.lineId)).toEqual(['rice', 'oil']);
  send.mockClear().mockResolvedValueOnce({ ...trip, version: 2 }).mockResolvedValueOnce({ ...trip, version: 3 });
  await restored.flush();
  expect(send.mock.calls[0][2]).toEqual(original);
  expect(send.mock.calls[1][0]).toContain('/lines/oil');
  expect(send.mock.calls[1][2]).toMatchObject({ version: 2, state: 'IN_BASKET' });
  first.retry();
  expect(first.getSnapshot().edits).toHaveLength(0);
  expect(send).toHaveBeenCalledTimes(2);
});

test('offline edits saved by the previous queue format keep their request identity', async () => {
  localStorage.setItem('recipeai-shopping-v1:7:trip', JSON.stringify({ trip, edits: [
    { lineId: 'rice', state: 'IN_BASKET', id: 'existing-request', version: 1 },
  ] }));
  vi.mocked(apiClient).mockResolvedValueOnce({ ...trip, version: 2 });
  const restored = new ShoppingTripQueue('7', trip);
  await restored.flush();
  expect(apiClient).toHaveBeenCalledWith(expect.stringContaining('/lines/rice'), true,
    { state: 'IN_BASKET', requestId: 'existing-request', version: 1 });
  expect(new ShoppingTripQueue('7', trip).getSnapshot().edits).toHaveLength(0);
});
test('a replay acknowledges the edit and keeps the newer trip for the next write', async () => {
  vi.mocked(apiClient).mockRejectedValueOnce(new Error('response lost'));
  const queue = new ShoppingTripQueue('7', trip);
  queue.enqueue({ lineId: 'rice', state: 'IN_BASKET' });
  await vi.waitFor(() => expect(queue.getSnapshot().error).toBe('offline'));
  const original = vi.mocked(apiClient).mock.calls[0][2];
  queue.enqueue({ lineId: 'oil', state: 'IN_BASKET' });

  const newer = { ...trip, version: 3 };
  const restored = new ShoppingTripQueue('7', newer);
  let versionAfterReplay: number | undefined;
  const send = vi.mocked(apiClient);
  send.mockResolvedValueOnce({ ...trip, version: 2 }).mockImplementationOnce(async () => {
    versionAfterReplay = cachedShoppingTrips('7')[0].version;
    return { ...newer, version: 4 };
  });
  await restored.flush();

  expect(send.mock.calls[1][2]).toEqual(original);
  expect(versionAfterReplay).toBe(3);
  expect(send.mock.calls[2][2]).toMatchObject({ version: 3, state: 'IN_BASKET' });
  expect(restored.getSnapshot().trip.version).toBe(4);
  expect(restored.getSnapshot().edits).toHaveLength(0);
});
test('conflicts preserve all choices and retry with fresh identities after refreshing the list',async()=>{
 vi.mocked(apiClient).mockRejectedValueOnce({status:409}).mockResolvedValueOnce({...trip,version:8});
 const queue=new ShoppingTripQueue('7',trip);queue.enqueue({lineId:'rice',state:'IN_BASKET'});
 await vi.waitFor(()=>expect(queue.getSnapshot().error).toBe('conflict'));
 const first=vi.mocked(apiClient).mock.calls[0][2] as {requestId:string};
 expect(queue.getSnapshot().edits).toHaveLength(1);
 const otherTab = new ShoppingTripQueue('7', trip);
 await otherTab.flush();
 expect(otherTab.getSnapshot().error).toBe('conflict');
 otherTab.reconnect();
 expect(apiClient).toHaveBeenCalledTimes(2);
 vi.mocked(apiClient).mockResolvedValueOnce({...trip,version:9});queue.retry();
 await vi.waitFor(()=>expect(queue.getSnapshot().edits).toHaveLength(0));
 expect(vi.mocked(apiClient).mock.calls[2][2]).toMatchObject({version:8,state:'IN_BASKET'});
 expect((vi.mocked(apiClient).mock.calls[2][2] as {requestId:string}).requestId).not.toBe(first.requestId);
});
test('undo while a save is in flight follows that save instead of cancelling an uncertain request',async()=>{
 let finish:(value:ShoppingTrip)=>void=()=>{};vi.mocked(apiClient).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;})).mockResolvedValueOnce({...trip,version:3});
 const queue=new ShoppingTripQueue('7',trip);queue.enqueue({lineId:'rice',state:'IN_BASKET'});queue.enqueue({lineId:'rice',state:'NEEDED'});
 expect(applyTripEdits(trip,queue.getSnapshot().edits).trip.lines[0].state).toBe('NEEDED');
 finish({...trip,version:2});await vi.waitFor(()=>expect(queue.getSnapshot().edits).toHaveLength(0));
 expect(vi.mocked(apiClient).mock.calls[1][2]).toMatchObject({version:2,state:'NEEDED'});
});
test('completed visits are never overlaid with pending choices and cannot be changed',async()=>{
 const completed={...trip,status:'COMPLETED'};
 expect(applyTripEdits(completed,[{lineId:'rice',state:'IN_BASKET'}])).toBe(completed);
 const queue=new ShoppingTripQueue('7',completed);queue.enqueue({lineId:'rice',state:'IN_BASKET'});
 expect(queue.getSnapshot().error).toBe('rejected');expect(apiClient).not.toHaveBeenCalled();
});
test('stock decisions are durable but do not invent a home quantity',async()=>{
 vi.mocked(apiClient).mockResolvedValueOnce({...trip,version:2});const queue=new ShoppingTripQueue('7',trip);
 queue.enqueue({lineId:'rice',decision:'HOME'});
 const shown=applyTripEdits(trip,queue.getSnapshot().edits).trip.lines[0];
 expect(shown).toMatchObject({toBuy:0,fromHome:0,needsReview:false});
 await vi.waitFor(()=>expect(queue.getSnapshot().edits).toHaveLength(0));
 expect(apiClient).toHaveBeenCalledWith('v4/shopping-trips/trip/lines/rice/stock',true,expect.objectContaining({decision:'HOME',version:1}));
});
test('quantities use readable same-dimension units and local count labels',()=>{
 expect(shoppingQuantity(1000,'g','pl')).toBe('1 kg');expect(shoppingQuantity(1200,'g','pl')).toBe('1,2 kg');expect(shoppingQuantity(1500,'ml','en')).toBe('1.5 l');expect(shoppingQuantity(2,'pcs','pl')).toBe('2 szt.');expect(shoppingQuantity(null,'g','pl')).toBe('');
});
