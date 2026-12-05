package org.jakub.backendapi.services;

import org.jakub.backendapi.dto.MealPlanDto.Store;
import org.jakub.backendapi.dto.StoreOfferDto.SourceStatus;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import java.time.*;
import java.util.*;

@Service
public class LidlPriceCatalogService {
    private static final Logger log = LoggerFactory.getLogger(LidlPriceCatalogService.class);

    private final LidlReviewCaptureService source;
    private final LidlPriceParser parser;
    private final LidlCatalogStore store;
    private final StoreOfferService offers;
    private final boolean enabled;
    private final LidlLeafletImportService leaflet;
    public LidlPriceCatalogService(LidlReviewCaptureService source, LidlPriceParser parser, LidlCatalogStore store,
                                    StoreOfferService offers, LidlLeafletImportService leaflet,
                                    @Value("${app.offers.lidl-price-import-enabled:false}") boolean enabled) {
        this.source = source; this.parser = parser; this.store = store; this.offers = offers; this.enabled = enabled; this.leaflet = leaflet;
    }
    public boolean enabled() { return enabled; }
    public void ensureFresh(Set<Store> selected) { ensureFresh(selected, false); }
    public void ensureFresh(Set<Store> selected, boolean forPlanning) {
        if (selected.contains(Store.LIDL)) refresh(false, forPlanning);
    }
    public LidlCatalogStore.Result refresh(boolean force) { return refresh(force, false); }
    private synchronized LidlCatalogStore.Result refresh(boolean force, boolean forPlanning) {
        if (!enabled) return store.latest();
        Instant now = Instant.now(); var latest = store.latest();
        boolean retry = latest != null && Set.of("LIVE_FETCH_INCOMPLETE", "LIVE_NO_SUPPORTED_PRICES", "LIVE_LEAFLET_FETCH_FAILED",
                "LIVE_LEAFLET_REVIEW_REQUIRED", "LIVE_LEAFLET_EXPIRED", "LIVE_LEAFLET_NO_SUPPORTED_PRICES").contains(latest.status());
        Duration lifetime = force ? Duration.ofSeconds(5) : forPlanning || retry ? Duration.ofMinutes(5) : Duration.ofHours(6);
        if (latest != null && latest.sourceVersion() == LidlCatalogStore.SOURCE_VERSION && latest.fetchedAt().isAfter(now.minus(lifetime))
                && leaflet.enabled() == latest.status().startsWith("LIVE_LEAFLET_")
                && latest.fetchedAt().atZone(ZoneId.of("Europe/Warsaw")).toLocalDate().equals(now.atZone(ZoneId.of("Europe/Warsaw")).toLocalDate())) return latest;
        if (leaflet.enabled()) {
            LidlLeafletImportService.Batch batch;
            try { batch = leaflet.fetch(force || forPlanning); }
            catch (RuntimeException failed) {
                String reason = Objects.toString(failed.getMessage(), "");
                String status = switch (reason) {
                    case "NO_CURRENT_LEAFLET" -> "LIVE_LEAFLET_EXPIRED";
                    case "UNREVIEWED_LEAFLET" -> "LIVE_LEAFLET_REVIEW_REQUIRED";
                    default -> "LIVE_LEAFLET_FETCH_FAILED";
                };
                if (status.equals("LIVE_LEAFLET_FETCH_FAILED")) {
                    log.warn("Lidl leaflet import failed: {}",
                            reason.matches("LEAFLET_[A-Z_]+") ? reason : failed.getClass().getSimpleName());
                } else {
                    log.info("Lidl leaflet catalog status: {}", status);
                }
                return store.save(List.of(), 0, false, Instant.now(), status, latest == null ? null : latest.leaflet());
            }
            String status = batch.reviewed()
                    ? (batch.prices().isEmpty() ? "LIVE_LEAFLET_EXPIRED" : "LIVE_LEAFLET_REVIEWED")
                    : (batch.prices().isEmpty() ? "LIVE_LEAFLET_NO_SUPPORTED_PRICES" : "LIVE_LEAFLET_AUTOMATIC");
            var result = store.save(batch.prices(), batch.summary().candidates(), !batch.prices().isEmpty() || batch.reviewed(),
                    Instant.now(), status, batch.summary());
            log.info("Lidl leaflet catalog refreshed: status={}, edition={}, products={}, published={}",
                    result.status(), batch.summary().startDate(), batch.summary().products(), result.published());
            return result;
        }
        Map<String, List<LidlPriceParser.Price>> supported = new HashMap<>(); Set<String> seen = new HashSet<>(); Set<String> conflicting = new HashSet<>(); boolean complete = true;
        Integer total = null;
        for (int offset = 0; ; offset += LidlReviewCaptureService.PRICE_PAGE_SIZE) {
            if (offset >= LidlReviewCaptureService.MAX_PRICE_PAGES * LidlReviewCaptureService.PRICE_PAGE_SIZE
                    || Instant.now().isAfter(now.plusSeconds(60))) { complete = false; break; }
            LidlReviewCaptureService.PricePage page;
            try { page = source.fetchPricePage(offset); }
            catch (RuntimeException failure) { complete = false; break; }
            if (total == null) total = page.total();
            if (total != page.total()) complete = false;
            for (var product : page.products()) {
                String id = product.path("productId").asText(); seen.add(id);
                var prices = parser.parse(product, now);
                if (conflicting.contains(id)) continue;
                var previous = supported.putIfAbsent(id, prices);
                if (previous != null && !previous.equals(prices)) { supported.remove(id); conflicting.add(id); }
            }
            if (offset + page.items() >= page.total()) break;
            if (page.items() != LidlReviewCaptureService.PRICE_PAGE_SIZE) { complete = false; break; }
        }
        if (total == null || seen.size() != total || !conflicting.isEmpty()) complete = false;
        return store.save(supported.values().stream().flatMap(List::stream).toList(), seen.size(), complete, Instant.now());
    }
    public org.jakub.backendapi.dto.StoreOfferDto.LeafletSummary importSummary() {
        var latest = store.latest(); return latest == null ? null : latest.leaflet();
    }
    public List<SourceStatus> status(Set<Store> selected, LocalDate day) {
        var latest = store.latest(); Instant now = Instant.now();
        return selected.stream().sorted().map(chain -> {
            int count = offers.eligible(Set.of(chain), day, now).size();
            String status = chain == Store.LIDL && enabled ? latest == null ? "LIVE_NOT_FETCHED" : latest.status()
                    : count > 0 ? "MANUAL_CATALOG" : "SOURCE_NOT_CONNECTED";
            return new SourceStatus(chain, status, count, chain == Store.LIDL && latest != null ? latest.fetchedAt() : null);
        }).toList();
    }
    public List<SourceStatus> statusForUser(String email, Set<Store> selected, LocalDate day) {
        return offers.availableTo(email) ? status(selected, day) : selected.stream().sorted()
                .map(s -> new SourceStatus(s, "FEATURE_DISABLED", 0, null)).toList();
    }
}
