package org.jakub.backendapi.services;

import org.jakub.backendapi.dto.MealPlanDto.Store;
import org.jakub.backendapi.dto.StoreOfferDto.SourceStatus;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.slf4j.LoggerFactory;
import java.time.*;
import java.util.*;
import java.util.concurrent.Executor;
import java.util.concurrent.atomic.AtomicBoolean;

@Service
public class LidlPriceCatalogService {
    static final long PUBLICATION_LOCK = 408712035749L;
    public enum LeafletMode { LEGACY, SHADOW, PUBLISH }
    private static final Set<String> RETRYABLE = Set.of("LIVE_FETCH_INCOMPLETE", "LIVE_NO_SUPPORTED_PRICES", "LIVE_LEAFLET_FETCH_FAILED",
            "LIVE_LEAFLET_REVIEW_REQUIRED", "LIVE_LEAFLET_EXPIRED", "LIVE_LEAFLET_NO_SUPPORTED_PRICES", "LIVE_LEAFLET_PARTIAL");
    private static final ZoneId WARSAW = ZoneId.of("Europe/Warsaw");
    private static final org.slf4j.Logger log = LoggerFactory.getLogger(LidlPriceCatalogService.class);
    private final LidlReviewCaptureService source;
    private final LidlPriceParser parser;
    private final LidlCatalogStore store;
    private final StoreOfferService offers;
    private final boolean enabled;
    private final LidlLeafletImportService leaflet;
    private final OfferImportService imports;
    private final JdbcTemplate jdbc;
    private final Executor executor;
    private final LeafletMode mode;
    private final AtomicBoolean pending = new AtomicBoolean();
    public LidlPriceCatalogService(LidlReviewCaptureService source, LidlPriceParser parser, LidlCatalogStore store,
                                    StoreOfferService offers, LidlLeafletImportService leaflet,
                                    OfferImportService imports, JdbcTemplate jdbc,
                                    @Qualifier("applicationTaskExecutor") Executor executor,
                                    @Value("${app.offers.lidl-leaflet-mode:LEGACY}") LeafletMode mode,
                                    @Value("${app.offers.lidl-price-import-enabled:false}") boolean enabled) {
        this.source = source; this.parser = parser; this.store = store; this.offers = offers; this.enabled = enabled; this.leaflet = leaflet;
        this.imports = imports; this.jdbc = jdbc; this.executor = executor; this.mode = mode;
    }
    public boolean enabled() { return enabled; }
    public void ensureFresh(Set<Store> selected) { if (selected.contains(Store.LIDL)) requestRefresh(false); }
    public void requestRefresh(boolean force) {
        if (!enabled || pending.get() || !due(store.latest(), Instant.now(), force) || !pending.compareAndSet(false, true)) return;
        try {
            executor.execute(() -> {
                try { refresh(force); }
                catch (RuntimeException failure) { log.warn("Lidl catalog refresh failed", failure); }
                finally { pending.set(false); }
            });
        } catch (java.util.concurrent.RejectedExecutionException rejected) {
            pending.set(false);
            log.warn("Lidl catalog refresh could not be queued", rejected);
        }
    }

    private boolean due(LidlCatalogStore.Result latest, Instant now, boolean force) {
        long lifetime = force ? 5 : latest != null && RETRYABLE.contains(latest.status()) ? 300 : 21600;
        if (!force && leaflet.enabled() && mode == LeafletMode.SHADOW) {
            var comparison = store.latestComparison();
            if (comparison == null || !comparison.status().equals("LEAFLET_PILOT_COMPLETE")) lifetime = 300;
        }
        return latest == null || latest.sourceVersion() != LidlCatalogStore.SOURCE_VERSION
                || !latest.fetchedAt().isAfter(now.minusSeconds(lifetime))
                || leaflet.enabled() != latest.status().startsWith("LIVE_LEAFLET_")
                || !Objects.equals(latest.mode(), leaflet.enabled() ? mode.name() : null)
                || !latest.fetchedAt().atZone(WARSAW).toLocalDate().equals(now.atZone(WARSAW).toLocalDate());
    }

    public synchronized LidlCatalogStore.Result refresh(boolean force) {
        if (!enabled) return store.latest();
        var latest = store.latest();
        if (!due(latest, Instant.now(), force)) return latest;
        return jdbc.execute((ConnectionCallback<LidlCatalogStore.Result>) connection -> {
            if (!connection.getMetaData().getDatabaseProductName().equals("PostgreSQL")) return refreshCatalog(force);
            try (var lock = connection.prepareStatement("select pg_try_advisory_lock(?)");
                 var unlock = connection.prepareStatement("select pg_advisory_unlock(?)")) {
                lock.setLong(1, PUBLICATION_LOCK);
                try (var result = lock.executeQuery()) {
                    result.next();
                    if (!result.getBoolean(1)) return store.latest();
                }
                try {
                    UUID run = store.startRefresh();
                    try { return refreshCatalog(force); }
                    finally { store.finishRefresh(run); }
                }
                finally {
                    unlock.setLong(1, PUBLICATION_LOCK);
                    unlock.execute();
                }
            }
        });
    }

    private LidlCatalogStore.Result refreshCatalog(boolean force) {
        Instant now = Instant.now();
        var latest = store.latest();
        if (!due(latest, now, force)) return latest;
        if (leaflet.enabled()) {
            var result = refreshLeaflet(force, latest);
            if (mode == LeafletMode.SHADOW) compareLeaflet(force);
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

    private LidlCatalogStore.Result refreshLeaflet(boolean force, LidlCatalogStore.Result latest) {
        try {
            var batch = mode == LeafletMode.PUBLISH ? leaflet.fetch(force, true) : leaflet.fetch(force);
            if (mode == LeafletMode.PUBLISH) imports.ingestLeaflet(batch);
            String status = batch.partial() ? "LIVE_LEAFLET_PARTIAL"
                    : batch.reviewed() ? (batch.prices().isEmpty() ? "LIVE_LEAFLET_EXPIRED" : "LIVE_LEAFLET_REVIEWED")
                    : (batch.prices().isEmpty() ? "LIVE_LEAFLET_NO_SUPPORTED_PRICES" : "LIVE_LEAFLET_AUTOMATIC");
            var prices = batch.partial() ? List.<LidlPriceParser.Price>of() : batch.prices();
            return store.save(prices, batch.summary().candidates(), !batch.partial() && (!prices.isEmpty() || batch.reviewed()),
                    Instant.now(), status, batch.summary(), mode.name());
        } catch (RuntimeException failed) {
            String status = switch (Objects.toString(failed.getMessage(), "")) {
                case "NO_CURRENT_LEAFLET", "LEAFLET_SOURCE_RETIRED" -> "LIVE_LEAFLET_EXPIRED";
                case "UNREVIEWED_LEAFLET" -> "LIVE_LEAFLET_REVIEW_REQUIRED";
                default -> "LIVE_LEAFLET_FETCH_FAILED";
            };
            log.warn("Lidl leaflet refresh ended with {} ({})", status, failed.getMessage());
            return store.save(List.of(), 0, false, Instant.now(), status, latest == null ? null : latest.leaflet(), mode.name());
        }
    }

    private void compareLeaflet(boolean force) {
        LidlLeafletImportService.Batch batch;
        try {
            batch = leaflet.fetch(force, true);
            imports.ingestLeaflet(batch);
        } catch (RuntimeException failed) {
            log.warn("Lidl comparison failed", failed);
            store.recordComparison(null, "LEAFLET_PILOT_FAILED");
            return;
        }
        store.recordComparison(batch, batch.partial() ? "LEAFLET_PILOT_PARTIAL" : "LEAFLET_PILOT_COMPLETE");
    }
    public org.jakub.backendapi.dto.StoreOfferDto.LeafletSummary importSummary() {
        var latest = store.latest(); return latest == null ? null : latest.leaflet();
    }
    public List<SourceStatus> status(Set<Store> selected, LocalDate day) {
        var latest = store.latest(); Instant now = Instant.now();
        boolean refreshing = enabled && selected.contains(Store.LIDL) && (pending.get() || store.refreshInProgress());
        return selected.stream().sorted().map(chain -> {
            int count = offers.eligible(Set.of(chain), day, now).size();
            String status = chain == Store.LIDL && enabled ? refreshing ? "LIVE_REFRESHING" : latest == null ? "LIVE_NOT_FETCHED" : latest.status()
                    : count > 0 ? "MANUAL_CATALOG" : "SOURCE_NOT_CONNECTED";
            return new SourceStatus(chain, status, count, chain == Store.LIDL && latest != null ? latest.fetchedAt() : null);
        }).toList();
    }
    public List<SourceStatus> statusForUser(String email, Set<Store> selected, LocalDate day) {
        return offers.availableTo(email) ? status(selected, day) : selected.stream().sorted()
                .map(s -> new SourceStatus(s, "FEATURE_DISABLED", 0, null)).toList();
    }
}
