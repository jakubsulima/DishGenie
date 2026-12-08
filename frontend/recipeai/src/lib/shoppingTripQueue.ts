import { apiClient } from './hooks';
import { type ShoppingTrip, type TripLine } from './weekCycle';

export type TripEdit = { lineId: string } & (
  { state: TripLine['state']; decision?: never; amount?: never; unit?: never } |
  { decision: 'HOME' | 'BUY' | 'CHECK'; amount?: number; unit?: string; state?: never }
);
type QueuedEdit = TripEdit & { id: string; version?: number; retryRequired?: boolean };
type StoredTrip = { trip?: ShoppingTrip; edits?: QueuedEdit[] };
type TripQueueSnapshot = { trip: ShoppingTrip; edits: QueuedEdit[]; syncing: boolean; error: 'offline' | 'conflict' | 'rejected' | null };
const cacheKey = (account: string, id: string) => `recipeai-shopping-v1:${account}:${id}`;

function readStorage<T>(key: string): T | null {
  try { return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null; }
  catch { return null; }
}

export function cachedShoppingTrips(account: string): ShoppingTrip[] {
  return Object.keys(localStorage).filter(key => key.startsWith(`recipeai-shopping-v1:${account}:`)).flatMap(key => {
    const trip = readStorage<StoredTrip>(key)?.trip;
    return trip?.id && Array.isArray(trip.trip?.lines) ? [trip] : [];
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
  private readonly key: string;
  private readonly editPrefix: string;
  constructor(account: string, initial: ShoppingTrip) {
    this.key = cacheKey(account, initial.id);
    this.editPrefix = `recipeai-shopping-edits-v1:${account}:${initial.id}:`;
    this.snapshot = { trip: initial, edits: [], syncing: false, error: null };

    const saved = readStorage<StoredTrip>(this.key);
    if (Array.isArray(saved?.edits) && saved.edits.length) {
      saved.edits.forEach((edit, index) => {
        const key = this.editKey(index, edit.id);
        if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify(edit));
      });
    }
    this.cacheTrip(initial, Boolean(saved?.edits));
    this.sync();
  }
  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    if (this.listeners.size === 0) window.addEventListener('storage', this.storageChanged);
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) window.removeEventListener('storage', this.storageChanged);
    };
  };
  private storageChanged = (event: StorageEvent) => {
    if (event.key === this.key || event.key?.startsWith(this.editPrefix)) this.sync();
  };
  private editKey(order: number, id: string) {
    return `${this.editPrefix}${String(order).padStart(16, '0')}:${id}`;
  }
  private readEdits() {
    return Object.keys(localStorage).filter(key => key.startsWith(this.editPrefix)).sort().flatMap(key => {
      const edit = readStorage<QueuedEdit>(key);
      return edit ? [{ key, edit }] : [];
    });
  }
  private cacheTrip(trip: ShoppingTrip, migrated = false) {
    const cached = readStorage<StoredTrip>(this.key)?.trip;
    if (!cached || cached.id !== trip.id || cached.version < trip.version || migrated) {
      const latest = cached?.id === trip.id && cached.version > trip.version ? cached : trip;
      localStorage.setItem(this.key, JSON.stringify({ trip: latest }));
    }
  }
  private sync(patch: Partial<Pick<TripQueueSnapshot, 'syncing' | 'error'>> = {}) {
    const cached = readStorage<StoredTrip>(this.key)?.trip;
    const trip = cached && cached.id === this.snapshot.trip.id && cached.version > this.snapshot.trip.version ? cached : this.snapshot.trip;
    const edits = this.readEdits().map(({ edit }) => edit);
    this.snapshot = { ...this.snapshot, ...patch, trip, edits };
    if (!edits.length) this.snapshot.error = null;
    else if (!this.working && edits[0].retryRequired && patch.error === undefined) this.snapshot.error = 'conflict';
    this.listeners.forEach(listener => listener());
  }
  receive(trip: ShoppingTrip) {
    if (trip.id !== this.snapshot.trip.id || trip.version <= this.snapshot.trip.version) return;
    this.cacheTrip(trip);
    this.sync();
  }
  enqueue(edit: TripEdit) {
    const id = crypto.randomUUID();
    const lastKey = this.readEdits().at(-1)?.key;
    const lastOrder = lastKey ? Number(lastKey.slice(this.editPrefix.length).split(':')[0]) : 0;
    const key = this.editKey(Math.max(Date.now(), lastOrder + 1), id);
    // Independent keys keep a tab's write from replacing another tab's pending changes.
    localStorage.setItem(key, JSON.stringify({ ...edit, id }));
    this.sync();
    if (!this.snapshot.error) void this.flush();
  }
  retry = () => { void this.flush(true); };
  reconnect = () => {
    if (this.snapshot.error === 'offline') this.sync({ error: null });
    void this.flush();
  };
  discard = () => {
    if (this.working) return;
    const pending = this.readEdits();
    void this.withLock(async () => {
      pending.forEach(({ key }) => localStorage.removeItem(key));
      this.sync({ error: null });
    });
  };
  private withLock(work: () => Promise<void>) {
    return navigator.locks ? navigator.locks.request(this.key, work) : work();
  }
  async flush(retry = false) {
    if (this.working || (this.snapshot.error && !retry)) return;
    this.sync(retry ? { error: null } : {});
    if (!this.snapshot.edits.length) return;
    this.working = true;
    this.sync({ syncing: true });
    try {
      await this.withLock(() => this.sendPending(retry));
    } finally { this.working = false; this.sync({ syncing: false }); }
  }
  private async sendPending(retry: boolean) {
    const url = `v4/shopping-trips/${this.snapshot.trip.id}`;
    for (let [pending] = this.readEdits(); pending; [pending] = this.readEdits()) {
      this.sync();
      if (!['DRAFT', 'IN_PROGRESS'].includes(this.snapshot.trip.status)) { this.sync({ error: 'rejected' }); return; }
      const { id, lineId, version: sentVersion, retryRequired, ...change } = pending.edit;
      if (retryRequired && !retry) { this.sync({ error: 'conflict' }); return; }
      retry = false;
      const version = sentVersion ?? this.snapshot.trip.version;
      const payload = JSON.stringify({ ...change, id, lineId, version });
      if (sentVersion === undefined) localStorage.setItem(pending.key, payload);

      try {
        const trip = await apiClient<ShoppingTrip>(`${url}/lines/${lineId}${change.decision ? '/stock' : ''}`, true, { ...change, requestId: id, version });
        this.cacheTrip(trip);
        if (readStorage<QueuedEdit>(pending.key)?.id === id) localStorage.removeItem(pending.key);
      } catch (failure) {
        // A tab may have already acknowledged the exact command while this request was in flight.
        if (readStorage<QueuedEdit>(pending.key)?.id !== id) continue;
        const status = failure && typeof failure === 'object' && 'status' in failure ? Number(failure.status) : 0;
        if (status !== 409) {
          this.sync({ error: status >= 400 && status < 500 && status !== 408 && status !== 429 ? 'rejected' : 'offline' });
          return;
        }
        try {
          this.cacheTrip(await apiClient<ShoppingTrip>(url));
          if (readStorage<QueuedEdit>(pending.key)?.id !== id) continue;
          localStorage.setItem(pending.key, JSON.stringify({ ...change, id: crypto.randomUUID(), lineId, retryRequired: true }));
          this.sync({ error: 'conflict' });
        } catch { this.sync({ error: 'offline' }); }
        return;
      }
    }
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
