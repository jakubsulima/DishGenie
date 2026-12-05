import { apiClient } from './hooks';
import { type ShoppingTrip, type TripLine } from './weekCycle';

export type TripEdit = { lineId: string } & (
  { state: TripLine['state']; decision?: never; amount?: never; unit?: never } |
  { decision: 'HOME' | 'BUY' | 'CHECK'; amount?: number; unit?: string; state?: never }
);
type QueuedEdit = TripEdit & { id: string; version?: number };
type TripQueueSnapshot = { trip: ShoppingTrip; edits: QueuedEdit[]; syncing: boolean; error: 'offline' | 'conflict' | 'rejected' | null };
const cacheKey = (account: string, id: string) => `recipeai-shopping-v1:${account}:${id}`;

export function cachedShoppingTrips(account: string): ShoppingTrip[] {
  return Object.keys(localStorage).filter(key => key.startsWith(`recipeai-shopping-v1:${account}:`)).flatMap(key => {
    try { const saved = JSON.parse(localStorage.getItem(key) ?? 'null'); return saved?.trip?.id && Array.isArray(saved.trip.trip?.lines) ? [saved.trip as ShoppingTrip] : []; }
    catch { return []; }
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function applyTripEdits(trip: ShoppingTrip, edits: TripEdit[]): ShoppingTrip {
  if (trip.status === 'COMPLETED' || trip.status === 'CANCELLED') return trip;
  return { ...trip, trip: { ...trip.trip, lines: trip.trip.lines.map(line => edits.filter(edit => edit.lineId === line.id).reduce((row, edit) => {
    if (edit.state) return { ...row, state: edit.state };
    const amount = edit.decision === 'HOME' ? 0 : edit.decision === 'BUY' ? edit.amount! : row.toBuy;
    return { ...row, state: 'NEEDED' as const, needsReview: edit.decision === 'CHECK', toBuy: amount, suggestedAmount: amount, unit: edit.unit ?? row.unit, packages: null };
  }, line)) } };
}

/** Serial, durable edits: an uncertain response is retried with its original ID and version. */
export class ShoppingTripQueue {
  private snapshot: TripQueueSnapshot;
  private listeners = new Set<() => void>();
  private working = false;
  private key: string;
  constructor(account: string, initial: ShoppingTrip) {
    this.key = cacheKey(account, initial.id);
    let saved: { trip?: ShoppingTrip; edits?: QueuedEdit[] } = {};
    try { saved = JSON.parse(localStorage.getItem(this.key) ?? '{}') ?? {}; } catch { /* Start from the server snapshot. */ }
    this.snapshot = { trip: saved.trip?.id === initial.id && saved.trip.version > initial.version ? saved.trip : initial, edits: Array.isArray(saved.edits) ? saved.edits : [], syncing: false, error: null };
    this.update({});
  }
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private update(patch: Partial<TripQueueSnapshot>) {
    const currentTrip = this.snapshot.trip;
    // Replayed commands can acknowledge the edit with an older trip version.
    const trip = patch.trip && patch.trip.version > currentTrip.version ? patch.trip : currentTrip;
    this.snapshot = { ...this.snapshot, ...patch, trip };
    localStorage.setItem(this.key, JSON.stringify({ trip: this.snapshot.trip, edits: this.snapshot.edits }));
    this.listeners.forEach(listener => listener());
  }
  receive(trip: ShoppingTrip) { if (trip.id === this.snapshot.trip.id && trip.version > this.snapshot.trip.version) this.update({ trip }); }
  enqueue(edit: TripEdit) {
    this.update({ edits: [...this.snapshot.edits, { ...edit, id: crypto.randomUUID() }] });
    if (!this.snapshot.error) void this.flush();
  }
  retry = () => { this.update({ error: null }); void this.flush(); };
  discard = () => { if (!this.working) this.update({ edits: [], error: null }); };
  async flush() {
    if (this.working || this.snapshot.error || !this.snapshot.edits.length) return;
    this.working = true; this.update({ syncing: true });
    try {
      while (this.snapshot.edits.length) {
        if (!['DRAFT', 'IN_PROGRESS'].includes(this.snapshot.trip.status)) { this.update({ error: 'rejected' }); break; }
        let edit = this.snapshot.edits[0];
        if (edit.version === undefined) {
          edit = { ...edit, version: this.snapshot.trip.version };
          this.update({ edits: [edit, ...this.snapshot.edits.slice(1)] });
        }
        try {
          const { id, lineId, version, ...change } = edit;
          const trip = await apiClient<ShoppingTrip>(`v4/shopping-trips/${this.snapshot.trip.id}/lines/${lineId}${edit.decision ? '/stock' : ''}`, true, { ...change, requestId: id, version });
          this.update({ trip, edits: this.snapshot.edits.slice(1) });
        } catch (failure) {
          const status = failure && typeof failure === 'object' && 'status' in failure ? Number(failure.status) : 0;
          if (status === 409) {
            try {
              const trip = await apiClient<ShoppingTrip>(`v4/shopping-trips/${this.snapshot.trip.id}`);
              // A conflict did not apply this command. Preserve the choice for an explicit retry with a fresh version/ID.
              this.update({ trip, edits: this.snapshot.edits.map(item => ({ ...item, version: undefined, id: crypto.randomUUID() })), error: 'conflict' });
            } catch { this.update({ error: 'offline' }); }
          } else this.update({ error: status >= 400 && status < 500 && status !== 408 && status !== 429 ? 'rejected' : 'offline' });
          break;
        }
      }
    } finally { this.working = false; this.update({ syncing: false }); }
  }
}

const queues = new Map<string, ShoppingTripQueue>();
export function shoppingTripQueue(account: string, initial: ShoppingTrip): ShoppingTripQueue {
  const key = cacheKey(account, initial.id);
  let queue = queues.get(key);
  // A cleared cache also clears a former session's in-memory queue.
  if (!queue || !localStorage.getItem(key)) { queue = new ShoppingTripQueue(account, initial); queues.set(key, queue); }
  return queue;
}
