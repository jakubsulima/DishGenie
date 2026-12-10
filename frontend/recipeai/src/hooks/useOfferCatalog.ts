import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlanStore } from '../lib/mealPlans';
import { promotionOffers } from '../lib/offerSelection';
import { refreshStorePrices, type CatalogOffer, type LeafletImportSummary } from '../lib/planPricing';
import { watchOffers } from '../lib/watchOffers';

type Result = { key: string; offers: CatalogOffer[]; sourceStatus: string; summary: LeafletImportSummary | null };
type Progress = { key: string; pending: boolean; forced: boolean; error: string };
const failedSources = new Set(['LIVE_LEAFLET_FETCH_FAILED', 'LIVE_LEAFLET_REVIEW_REQUIRED', 'LIVE_FETCH_INCOMPLETE', 'LIVE_LEAFLET_PARTIAL', 'LOAD_FAILED']);

export function useOfferCatalog(store: PlanStore, shoppingDate: string, enabled: boolean) {
  const key = `${store}/${shoppingDate}`;
  const [result, setResult] = useState<Result | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const active = useRef<{ controller: AbortController; forced: boolean } | null>(null);

  const load = useCallback(async (forced: boolean) => {
    if (!enabled || forced && active.current?.forced) return;
    active.current?.controller.abort();
    const request = { controller: new AbortController(), forced };
    const { signal } = request.controller;
    active.current = request;
    setProgress({ key, pending: true, forced, error: '' });
    try {
      if (forced && store === 'LIDL') await refreshStorePrices();
      if (signal.aborted) return;
      await watchOffers([store], shoppingDate, response => {
        const offers = promotionOffers(response.offers);
        setResult(previous => ({ key, sourceStatus: response.sourceStatus, summary: response.importSummary ?? null,
          offers: response.sourceStatus === 'LIVE_REFRESHING' && !offers.length && previous?.key === key ? previous.offers : offers }));
      }, signal);
    } catch (failure) {
      if (signal.aborted) return;
      const limited = failure && typeof failure === 'object' && 'status' in failure && failure.status === 429;
      setProgress({ key, pending: false, forced, error: limited ? 'Please wait before refreshing store prices again.'
        : 'Could not refresh promotions. Your selections are kept.' });
      setResult(previous => previous?.key === key ? previous : { key, offers: [], sourceStatus: 'LOAD_FAILED', summary: null });
    } finally {
      if (!signal.aborted) {
        active.current = null;
        setProgress(previous => previous?.key === key ? { ...previous, pending: false } : previous);
      }
    }
  }, [enabled, key, shoppingDate, store]);

  useEffect(() => {
    void load(false);
    return () => { active.current?.controller.abort(); active.current = null; };
  }, [load]);

  const current = result?.key === key ? result : null;
  const running = progress?.key === key ? progress : null;
  const failed = Boolean(current && failedSources.has(current.sourceStatus));
  return {
    offers: enabled ? current?.offers ?? [] : [], summary: current?.summary ?? null,
    loading: enabled && (!current || current.sourceStatus === 'LIVE_REFRESHING' && !current.offers.length && Boolean(running?.pending)),
    refreshing: Boolean(running?.pending),
    error: running?.error || (failed ? 'Could not refresh promotions. Your selections are kept.' : ''),
    updated: Boolean(running?.forced && !running.pending && !running.error && !failed && current?.sourceStatus !== 'LIVE_REFRESHING'),
    stillRefreshing: Boolean(current?.sourceStatus === 'LIVE_REFRESHING' && !running?.pending),
    refresh: () => { void load(true); },
  };
}
