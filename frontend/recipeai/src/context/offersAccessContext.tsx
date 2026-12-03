/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useUser } from './context';
import { apiClient } from '../lib/hooks';

// Standalone components may be rendered without the application provider (e.g. tests).
const OffersAccessContext = createContext<boolean | null>(true);
export const useOffersAccessStatus = () => useContext(OffersAccessContext);
export const useOffersAccess = () => useOffersAccessStatus() === true;
export function OffersAccessProvider({ children }: { children: ReactNode }) {
  const { user } = useUser();
  const email = user?.email;
  const admin = user?.role === 'ADMIN';
  const [access, setAccess] = useState<{ email: string; available: boolean } | null>(null);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (!email || admin) return;
      void apiClient<{ available: boolean }>('v2/offers/access').then(result => {
        if (!active) return;
        setAccess({ email, available: result.available === true });
        if (!result.available) localStorage.removeItem('recipeai-offers-ready');
      }).catch(() => { if (active) setAccess({ email, available: false }); });
    };
    const storage = (event: StorageEvent) => { if (event.key === 'recipeai-offers-access-change') refresh(); };
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('offers-access-changed', refresh);
    window.addEventListener('storage', storage);
    return () => { active = false; window.removeEventListener('focus', refresh); window.removeEventListener('offers-access-changed', refresh); window.removeEventListener('storage', storage); };
  }, [email, admin]);
  const available = !email ? false : admin ? true : access?.email === email ? access.available : null;
  return <OffersAccessContext.Provider value={available}>{children}</OffersAccessContext.Provider>;
}
