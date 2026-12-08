package org.jakub.backendapi.services;
import org.jakub.backendapi.dto.OfferImportDto.*;
import org.jakub.backendapi.dto.MealPlanDto.Store;
import org.jakub.backendapi.dto.StoreOfferDto.Offer;
import org.jakub.backendapi.entities.OfferImportBatch;
import org.jakub.backendapi.repositories.OfferImportBatchRepository;
import org.jakub.backendapi.repositories.StoreOfferRepository;
import org.jakub.backendapi.exceptions.AppException;
import org.springframework.http.HttpStatus;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
@Service
public class OfferImportService {
    private static final String LEAFLET_ADAPTER = "lidl-leaflet-ocr-v1";
    private final OfferImportBatchRepository batches;
    private final StoreOfferService offers;
    private final ObjectMapper json;
    private final StoreOfferRepository storeOffers;
    private final LidlCatalogStore catalog;
    private final JdbcTemplate jdbc;
    private final LidlPriceCatalogService.LeafletMode leafletMode;
    public OfferImportService(OfferImportBatchRepository batches, StoreOfferService offers, ObjectMapper json,
                              StoreOfferRepository storeOffers, LidlCatalogStore catalog, JdbcTemplate jdbc,
                              @Value("${app.offers.lidl-leaflet-mode:PUBLISH}") LidlPriceCatalogService.LeafletMode leafletMode) {
        this.batches = batches; this.offers = offers; this.json = json;
        this.storeOffers = storeOffers; this.catalog = catalog; this.jdbc = jdbc; this.leafletMode = leafletMode;
    }
    @Transactional
    public View ingest(Input input) {
        if (input.adapter().equals(LEAFLET_ADAPTER)) throw error("This adapter only accepts the official leaflet import.", HttpStatus.BAD_REQUEST);
        return ingestBatch(input);
    }
    @Transactional
    public void ingestLeaflet(LidlLeafletImportService.Batch batch) {
        List<Candidate> review = batch.reviewCandidates();
        for (int start = 0; start < review.size(); start += 500) {
            var chunk = review.subList(start, Math.min(start + 500, review.size()));
            String evidenceVersion = UUID.nameUUIDFromBytes(json.writeValueAsBytes(chunk)).toString();
            ingestBatch(new Input(LEAFLET_ADAPTER, batch.summary().pdfSha256() + "-" + evidenceVersion,
                    Store.LIDL, Instant.now(), null, true, chunk.size(), chunk));
        }
    }
    private View ingestBatch(Input input) {
        if (input.fetchedAt().isAfter(Instant.now()) || input.sourceUpdatedAt() != null && input.sourceUpdatedAt().isAfter(input.fetchedAt()))
            throw error("Invalid source timestamps.", HttpStatus.BAD_REQUEST);
        UUID id = UUID.nameUUIDFromBytes((input.adapter() + "|" + input.store() + "|" + input.sourceBatchId()).getBytes(StandardCharsets.UTF_8));
        var existing = batches.findById(id);
        if (existing.isPresent()) {
            var previous = read(existing.get());
            if (!signature(previous.input()).equals(signature(input))) throw error("Source batch ID reused with different content.", HttpStatus.CONFLICT);
            return new View(existing.get().getVersion(), previous);
        }
        Set<String> ids = new HashSet<>();
        boolean complete = input.complete() && input.expectedCount() == input.candidates().size()
                && input.candidates().stream().allMatch(c -> ids.add(c.sourceProductId()));
        var rows = input.candidates().stream().map(c -> new Row(c, "NEEDS_REVIEW", complete ? "VERIFY_MAPPING_SCOPE_PRICE_AND_CONDITIONS" : "INCOMPLETE_BATCH", null)).toList();
        var batch = new Batch(id, Instant.now(), complete ? "NEEDS_REVIEW" : "INCOMPLETE", input, rows);
        var entity = new OfferImportBatch(); entity.setId(id); entity.setCreatedAt(batch.importedAt()); entity.setStatus(batch.status()); entity.setDocument(json.writeValueAsString(batch));
        return new View(batches.saveAndFlush(entity).getVersion(), batch);
    }
    @Transactional(readOnly = true)
    public List<View> recent() { return batches.findTop30ByOrderByCreatedAtDesc().stream().map(e -> new View(e.getVersion(), read(e))).toList(); }
    public record Comparison(LidlPriceCatalogService.LeafletMode mode, LidlCatalogStore.Result latest) {}
    public Comparison comparison() { return new Comparison(leafletMode, catalog.latestComparison()); }
    @Transactional(readOnly = true)
    public tools.jackson.databind.JsonNode leafletEvidence(UUID id, int index) {
        Batch batch = batches.findById(id).map(this::read)
                .orElseThrow(() -> error("Import not found.", HttpStatus.NOT_FOUND));
        if (!batch.input().adapter().equals(LEAFLET_ADAPTER) || index < 0 || index >= batch.rows().size())
            throw error("Source card not found.", HttpStatus.NOT_FOUND);
        return json.readTree(batch.rows().get(index).source().evidence());
    }
    @Transactional
    public View review(UUID id, Review review) {
        var entity = batches.lock(id).orElseThrow(() -> error("Import not found.", HttpStatus.NOT_FOUND)); Batch batch = read(entity);
        if (entity.getVersion() != review.version()) throw error("Import changed. Reload before reviewing.", HttpStatus.CONFLICT);
        if (batch.status().equals("INCOMPLETE") || review.index() >= batch.rows().size()) throw error("Incomplete batch cannot publish prices.", HttpStatus.CONFLICT);
        var rows = new ArrayList<>(batch.rows()); var row = rows.get(review.index());
        boolean leaflet = batch.input().adapter().equals(LEAFLET_ADAPTER);
        if (!row.status().equals("NEEDS_REVIEW") && !(leaflet && row.status().equals("APPROVED")
                && leafletMode == LidlPriceCatalogService.LeafletMode.PUBLISH))
            throw error("Candidate already reviewed.", HttpStatus.CONFLICT);
        if (review.reject()) {
            if (leaflet && (review.reason() == null || review.reason().isBlank())) throw error("Provide a rejection reason.", HttpStatus.BAD_REQUEST);
            rows.set(review.index(), new Row(row.source(), "REJECTED", review.reason(), null));
        }
        else {
            var offer = review.offer();
            if (offer == null || offer.store() != batch.input().store() || !offer.sourceUrl().equals(row.source().sourceUrl())) throw error("Confirm source and store before publication.", HttpStatus.BAD_REQUEST);
            if (leaflet) {
                rows.set(review.index(), reviewLeaflet(batch, row, review));
            } else {
                UUID offerId = UUID.nameUUIDFromBytes((offer.store() + "|" + row.source().sourceProductId() + "|" + offer.validFrom() + "|" + offer.validTo()).getBytes(StandardCharsets.UTF_8));
                var published = offers.publish(offerId, offer);
                rows.set(review.index(), new Row(row.source(), "PUBLISHED", review.reason(), published));
            }
        }
        String status = rows.stream().anyMatch(r -> r.status().equals("NEEDS_REVIEW")) ? "NEEDS_REVIEW" : "REVIEWED";
        Batch result = new Batch(batch.id(), batch.importedAt(), status, batch.input(), List.copyOf(rows));
        entity.setStatus(status); entity.setDocument(json.writeValueAsString(result));
        return new View(batches.saveAndFlush(entity).getVersion(), result);
    }

    private Row reviewLeaflet(Batch batch, Row row, Review review) {
        // The worker holds the same lock while it validates and publishes a revision.
        lockLeafletPublication();
        var evidence = json.readTree(row.source().evidence());
        String hash = evidence.path("pdfSha256").asText();
        var current = leafletMode == LidlPriceCatalogService.LeafletMode.PUBLISH ? catalog.latest() : catalog.latestComparison();
        if (current == null || current.leaflet() == null || !hash.equals(current.leaflet().pdfSha256())
                || !batch.input().sourceBatchId().startsWith(hash + "-") || !LidlCatalogStore.sameSource(current.leaflet().sourceUrl(), row.source().sourceUrl()))
            throw error("Leaflet changed. Review the current source revision.", HttpStatus.CONFLICT);
        var input = review.offer();
        offers.validate(input);
        if (leafletMode != LidlPriceCatalogService.LeafletMode.PUBLISH)
            return new Row(row.source(), "APPROVED", review.reason(), new Offer(null, 0, false, input));
        var quantity = evidence.path("quantity");
        String originalTitle = evidence.path("name").asText(input.productName());
        var amount = quantity.path("amount").isString() ? new java.math.BigDecimal(quantity.path("amount").asText()) : input.packageAmount();
        String key = LidlCatalogStore.cardKey(input.sourceUrl(), originalTitle, amount, quantity.path("unit").asText(input.unit()));
        UUID offerId = UUID.nameUUIDFromBytes((LEAFLET_ADAPTER + "|" + hash + "|" + key + "|" + input.validFrom() + "|" + input.validTo())
                .getBytes(StandardCharsets.UTF_8));
        var published = offers.publish(offerId, input);
        var entity = storeOffers.findById(offerId).orElseThrow();
        entity.setSourceType(LidlCatalogStore.REVIEW_SOURCE_TYPE);
        entity.setSourceRevision(hash);
        entity.setSourceCardKey(key);
        return new Row(row.source(), "PUBLISHED", review.reason(), published);
    }

    private void lockLeafletPublication() {
        jdbc.execute((ConnectionCallback<Void>) connection -> {
            if (connection.getMetaData().getDatabaseProductName().equals("PostgreSQL")) {
                try (var lock = connection.prepareStatement("select pg_try_advisory_xact_lock(?)")) {
                    lock.setLong(1, LidlPriceCatalogService.PUBLICATION_LOCK);
                    try (var result = lock.executeQuery()) {
                        if (!result.next() || !result.getBoolean(1)) throw error("Leaflet is refreshing. Retry this review shortly.", HttpStatus.CONFLICT);
                    }
                }
            }
            return null;
        });
    }
    private String signature(Input input) {
        return json.writeValueAsString(new Input(input.adapter(), input.sourceBatchId(), input.store(), Instant.EPOCH,
                input.sourceUpdatedAt(), input.complete(), input.expectedCount(), input.candidates()));
    }
    private Batch read(OfferImportBatch entity) { return json.readValue(entity.getDocument(), Batch.class); }
    private AppException error(String message, HttpStatus status) { return new AppException(message, status); }
}
