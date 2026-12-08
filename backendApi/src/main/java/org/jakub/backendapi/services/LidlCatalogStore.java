package org.jakub.backendapi.services;

import org.jakub.backendapi.dto.MealPlanDto.Store;
import org.jakub.backendapi.dto.StoreOfferDto.*;
import org.jakub.backendapi.entities.*;
import org.jakub.backendapi.repositories.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.*;

@Service
public class LidlCatalogStore {
    public static final String SOURCE_TYPE = "LIDL_PUBLIC";
    static final String OCR_SOURCE_TYPE = "LIDL_LEAFLET_OCR";
    static final String REVIEW_SOURCE_TYPE = "LIDL_LEAFLET_REVIEW";
    public static final int SOURCE_VERSION = 13;
    public record Result(UUID id, Instant fetchedAt, String status, int candidates, int published, int sourceVersion, LeafletSummary leaflet,
                         String mode) {
        public Result(UUID id, Instant fetchedAt, String status, int candidates, int published, int sourceVersion) {
            this(id, fetchedAt, status, candidates, published, sourceVersion, null, null);
        }
    }
    private final StoreOfferRepository repository;
    private final IngredientRepository ingredients;
    private final StoreOfferService offers;
    private final OfferSourceRunRepository runs;
    private final ObjectMapper json;
    public LidlCatalogStore(StoreOfferRepository repository, IngredientRepository ingredients, StoreOfferService offers,
                            OfferSourceRunRepository runs, ObjectMapper json) {
        this.repository = repository; this.ingredients = ingredients; this.offers = offers; this.runs = runs; this.json = json;
    }
    @Transactional
    public Result save(List<LidlPriceParser.Price> prices, int candidates, boolean allPagesFetched, Instant fetchedAt) {
        return save(prices, candidates, allPagesFetched, fetchedAt, null, null);
    }
    @Transactional
    public Result save(List<LidlPriceParser.Price> prices, int candidates, boolean allPagesFetched, Instant fetchedAt,
                       String sourceStatus, LeafletSummary leaflet) {
        return save(prices, candidates, allPagesFetched, fetchedAt, sourceStatus, leaflet, null);
    }
    @Transactional
    public Result save(List<LidlPriceParser.Price> prices, int candidates, boolean allPagesFetched, Instant fetchedAt,
                       String sourceStatus, LeafletSummary leaflet, String mode) {
        String type = "PUBLISH".equals(mode) && leaflet != null ? OCR_SOURCE_TYPE : SOURCE_TYPE;
        Map<UUID, StoreOffer> old = new HashMap<>();
        repository.findBySourceType(SOURCE_TYPE).forEach(o -> old.put(o.getId(), o));
        repository.findBySourceType(OCR_SOURCE_TYPE).forEach(o -> old.put(o.getId(), o));
        var oldSources = new HashMap<UUID, Publish>();
        old.forEach((id, offer) -> oldSources.put(id, json.readValue(offer.getDocument(), Publish.class)));
        Set<UUID> kept = new HashSet<>();
        Map<String, BigDecimal> regular = new HashMap<>();
        prices.stream().filter(p -> p.variant().equals("regular")).forEach(p -> regular.put(p.productId(), p.price()));
        for (var p : prices) {
            UUID id = UUID.nameUUIDFromBytes((type + ":" + p.productId() + ":" + p.variant() + ":" + p.from() + ":" + p.to()
                    + ":" + p.price() + ":" + p.conditions()).getBytes(StandardCharsets.UTF_8));
            if (!kept.add(id)) continue;
            Ingredient ingredient = ingredients.findByNameIgnoreCase(p.ingredient().ingredientName()).orElseGet(() -> {
                var added = new Ingredient(null, p.ingredient().ingredientName(), List.of());
                added.setCanonicalName(p.ingredient().ingredientName().toLowerCase(Locale.ROOT)); return ingredients.saveAndFlush(added);
            });
            long version = old.containsKey(id) ? old.get(id).getVersion() : 0;
            var input = new Publish(version, Store.LIDL, ingredient.getId(), p.title(), p.amount(), p.unit(), p.price(),
                    p.minimum(), p.multiple(), p.maximum(), p.loyalty(), p.from(), p.to(), p.sourceUrl(),
                    p.conditions() + (p.weighted() ? " Szacunkowy koszt zależy od rzeczywistej masy zakupu." : ""),
                    fetchedAt, true, !p.weighted(), true, p.coupon(), p.bundlePrice(), p.bundleSize(),
                    p.variant().equals("promotion") ? regular.get(p.productId()) : null,
                    p.ingredient().category(), p.weighted(), p.weighted() ? BigDecimal.ONE : null, p.maximumAmount());
            offers.publish(id, input);
            var entity = repository.findById(id).orElseThrow(); entity.setSourceType(type); entity.setIngredientKey(p.ingredient().key());
            if (leaflet != null) {
                entity.setSourceRevision(leaflet.pdfSha256());
                entity.setSourceCardKey(cardKey(p.sourceUrl(), p.title(), p.amount(), p.unit()));
            }
        }
        if (allPagesFetched) {
            LocalDate today = fetchedAt.atZone(ZoneId.of("Europe/Warsaw")).toLocalDate();
            old.values().stream().filter(o -> type.equals(o.getSourceType()) && o.isActive() && !kept.contains(o.getId())).filter(o -> {
                String previous = oldSources.get(o.getId()).sourceUrl();
                if (leaflet == null) return !isLeaflet(previous);
                return o.getValidTo().isBefore(today) || sameSource(previous, leaflet.sourceUrl());
            }).forEach(o -> o.setActive(false));
            if (leaflet != null && OCR_SOURCE_TYPE.equals(type)) repository.findBySourceType(REVIEW_SOURCE_TYPE).stream()
                    .filter(o -> o.isActive() && !Objects.equals(o.getSourceRevision(), leaflet.pdfSha256()))
                    .filter(o -> sameSource(json.readValue(o.getDocument(), Publish.class).sourceUrl(), leaflet.sourceUrl()))
                    .forEach(o -> o.setActive(false));
        }
        String status = sourceStatus != null ? sourceStatus : !allPagesFetched ? "LIVE_FETCH_INCOMPLETE" : prices.isEmpty() ? "LIVE_NO_SUPPORTED_PRICES" : "LIVE_PARTIAL";
        return saveRun(new Result(UUID.randomUUID(), fetchedAt, status, candidates, kept.size(), SOURCE_VERSION, leaflet, mode));
    }

    @Transactional
    public void recordComparison(LidlLeafletImportService.Batch batch, String status) {
        saveRun(new Result(UUID.randomUUID(), Instant.now(), status, batch == null ? 0 : batch.summary().candidates(),
                0, SOURCE_VERSION, batch == null ? null : batch.summary(), "SHADOW"));
    }

    private Result saveRun(Result result) {
        var run = new OfferSourceRun(); run.setId(result.id()); run.setCreatedAt(result.fetchedAt()); run.setStatus(result.status());
        run.setDocument(json.writeValueAsString(result)); runs.saveAndFlush(run);
        return result;
    }
    @Transactional(readOnly = true)
    public Result latest() {
        return latest("LIVE_");
    }
    @Transactional(readOnly = true)
    public Result latestComparison() { return latest("LEAFLET_PILOT_"); }

    @Transactional
    public UUID startRefresh() {
        return saveRun(new Result(UUID.randomUUID(), Instant.now(), "LEAFLET_WORKER_ACTIVE", 0, 0, SOURCE_VERSION)).id();
    }

    @Transactional
    public void finishRefresh(UUID id) { runs.deleteById(id); }

    @Transactional(readOnly = true)
    public boolean refreshInProgress() {
        return runs.findFirstByStatusStartingWithOrderByCreatedAtDesc("LEAFLET_WORKER_ACTIVE")
                .filter(run -> run.getCreatedAt().isAfter(Instant.now().minusSeconds(200))).isPresent();
    }

    private Result latest(String prefix) {
        return runs.findFirstByStatusStartingWithOrderByCreatedAtDesc(prefix)
                .map(r -> json.readValue(r.getDocument(), Result.class)).orElse(null);
    }

    static boolean sameSource(String first, String second) { return sourcePath(first).equals(sourcePath(second)); }
    static boolean isLeaflet(String source) { return source.contains("/l/pl/gazetki/"); }
    static String sourcePath(String source) { return source.split("\\?", 2)[0]; }
    static String cardKey(String url, String title, BigDecimal amount, String unit) {
        String key = sourcePath(url) + "|" + PriceIngredientKeys.normalize(title) + "|" + amount.stripTrailingZeros().toPlainString() + "|" + unit;
        return UUID.nameUUIDFromBytes(key.getBytes(StandardCharsets.UTF_8)).toString();
    }
}
