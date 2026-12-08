import { useEffect, useState, useSyncExternalStore } from 'react';
import { useUser } from '../context/context';
import { shoppingTripQueue, applyTripEdits } from '../lib/shoppingTripQueue';
import type { ShoppingTrip } from '../lib/weekCycle';

export default function useShoppingTripQueue(initial: ShoppingTrip, onSaved: (trip: ShoppingTrip) => void) {
  const { user } = useUser();
  const [queue] = useState(() => shoppingTripQueue(String(user?.id ?? 'session'), initial));
  const snapshot = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  useEffect(() => { queue.receive(initial); }, [initial, queue]);
  useEffect(() => {
    void queue.flush();
    window.addEventListener('online', queue.reconnect);
    return () => window.removeEventListener('online', queue.reconnect);
  }, [queue]);
  useEffect(() => { if (snapshot.trip.version > initial.version) onSaved(snapshot.trip); }, [snapshot.trip, initial.version, onSaved]);
  return { queue, ...snapshot, displayed: applyTripEdits(snapshot.trip, snapshot.edits) };
}
