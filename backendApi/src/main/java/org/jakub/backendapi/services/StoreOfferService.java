package org.jakub.backendapi.services;

import org.jakub.backendapi.dto.MealPlanDto.Store;
import org.jakub.backendapi.dto.StoreOfferDto.*;
import org.jakub.backendapi.entities.StoreOffer;
import org.jakub.backendapi.repositories.*;
import org.jakub.backendapi.exceptions.AppException;
import org.springframework.http.HttpStatus;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;
import java.net.URI;
import java.time.*;
import java.util.*;

@Service
public class StoreOfferService {
    public static final Duration MAX_AGE = Duration.ofHours(48);
    private final StoreOfferRepository offers;
    private final IngredientRepository ingredients;
    private final ObjectMapper json;
    private final OfferFeatureService feature;
    private final boolean enhancedLeaflets;
    private record SourceCard(String key, String revision) {
        SourceCard(StoreOffer offer) { this(offer.getSourceCardKey(), offer.getSourceRevision()); }
    }
    public StoreOfferService(StoreOfferRepository offers, IngredientRepository ingredients, ObjectMapper json, OfferFeatureService feature,
                             @Value("${app.offers.lidl-leaflet-mode:PUBLISH}") LidlPriceCatalogService.LeafletMode mode,
                             @Value("${app.offers.lidl-leaflet-import-enabled:true}") boolean leafletEnabled) {
        this.offers = offers; this.ingredients = ingredients; this.json = json; this.feature = feature;
        this.enhancedLeaflets = leafletEnabled && mode == LidlPriceCatalogService.LeafletMode.PUBLISH;
    }
    @Transactional
    public Offer publish(UUID id, Publish input) {
        validate(input);
        StoreOffer entity = offers.findById(id).orElse(null);
        if (entity == null) {
            if (input.version() != 0) throw new AppException("Offer no longer exists.", HttpStatus.CONFLICT);
            entity = new StoreOffer(); entity.setId(id);
        } else if (entity.getVersion() != input.version()) throw new AppException("Offer changed. Reload before editing.", HttpStatus.CONFLICT);
        entity.setStore(input.store()); entity.setValidFrom(input.validFrom()); entity.setValidTo(input.validTo());
        entity.setVerifiedAt(input.verifiedAt()); entity.setActive(true); entity.setDocument(json.writeValueAsString(input));
        return view(offers.saveAndFlush(entity));
    }
    void validate(Publish input) {
        Instant now = Instant.now();
        if (input.packagePrice() == null && input.bundlePrice() == null) bad("A package/basis price or an exact bundle price is required.");
        if (input.weighted() && input.packagePrice() == null) bad("A weighted offer needs a price for its declared weight basis.");
        if (!input.weighted() && input.maximumAmount() != null) bad("Weight limits require weighted sale mode.");
        if (input.validTo().isBefore(input.validFrom()) || input.verifiedAt().isAfter(now)
                || input.verifiedAt().isBefore(now.minus(MAX_AGE))) bad("Invalid offer dates or stale verification.");
        if (!input.nationwide() || (!input.fixedPackage() && !input.weighted()) || !input.conditionsVerified()) bad("Only verified nationwide packaged offers are supported.");
        if (!ingredients.existsById(input.ingredientId())) bad("Unknown ingredient mapping.");
        if (input.maximumPackages() != null && (input.maximumPackages() < input.minimumPackages()
                || input.minimumPackages() + (input.packageMultiple() - input.minimumPackages() % input.packageMultiple()) % input.packageMultiple() > input.maximumPackages()))
            bad("Package limits cannot satisfy this offer.");
        if (input.unit().equals("pcs") && input.packageAmount().stripTrailingZeros().scale() > 0) bad("Package piece count must be whole.");
        if (input.weighted() && (!input.unit().equals("g") || input.fixedPackage() || input.weightStep() == null
                || input.minimumPackages() != 1 || input.packageMultiple() != 1 || input.maximumPackages() != null
                || input.bundlePrice() != null)) bad("Unsupported weighted conditions.");
        if ((input.bundlePrice() == null) != (input.bundleSize() == null)) bad("Bundle price and size must be provided together.");
        if (input.bundleSize() != null && (input.weighted() || input.minimumPackages() % input.bundleSize() != 0
                || input.packageMultiple() % input.bundleSize() != 0)) bad("Only complete bundles are supported.");
        validateSource(input);
    }
    @Transactional
    public void withdraw(UUID id, long version) {
        StoreOffer entity = offers.findById(id).orElseThrow(() -> new AppException("Offer not found.", HttpStatus.NOT_FOUND));
        if (entity.getVersion() != version) throw new AppException("Offer changed.", HttpStatus.CONFLICT);
        entity.setActive(false); offers.saveAndFlush(entity);
    }
    @Transactional(readOnly = true)
    public List<Offer> recent() { return offers.findTop100ByOrderByVerifiedAtDesc().stream().map(this::view).toList(); }
    @Transactional(readOnly = true)
    public List<Offer> eligibleForUser(String email, Set<Store> stores, LocalDate day, Instant now) {
        return availableTo(email) ? eligible(stores, day, now) : List.of();
    }
    public boolean availableTo(String email) { return feature.available(email); }
    public void requireAvailableTo(String email) { feature.requireAvailable(email); }
    @Transactional(readOnly = true)
    public List<Offer> eligible(Set<Store> stores, LocalDate day, Instant now) {
        var saved = offers.findByActiveTrueAndStoreInAndValidFromLessThanEqualAndValidToGreaterThanEqualAndVerifiedAtGreaterThanEqual(
                stores, day, day, now.minus(MAX_AGE));
        var cardKeys = new HashSet<String>();
        saved.stream().filter(this::automaticLidl).map(StoreOffer::getSourceCardKey).filter(Objects::nonNull).forEach(cardKeys::add);
        var overrides = new HashSet<SourceCard>();
        // A review decides the fate of the source card. The corrected price has its own freshness window.
        if (enhancedLeaflets && !cardKeys.isEmpty()) offers.findBySourceTypeAndSourceCardKeyIn(LidlCatalogStore.REVIEW_SOURCE_TYPE, cardKeys)
                .stream().map(SourceCard::new).forEach(overrides::add);
        // A published OCR edition replaces its legacy source independently of the dates or freshness of its prices.
        Set<String> ocrEditions = enhancedLeaflets && saved.stream().anyMatch(o -> LidlCatalogStore.SOURCE_TYPE.equals(o.getSourceType()))
                ? offers.findBySourceType(LidlCatalogStore.OCR_SOURCE_TYPE).stream().map(this::sourcePath).collect(java.util.stream.Collectors.toSet())
                : Set.of();
        return saved.stream()
                .filter(o -> enhancedLeaflets || !Set.of(LidlCatalogStore.REVIEW_SOURCE_TYPE, LidlCatalogStore.OCR_SOURCE_TYPE).contains(o.getSourceType()))
                // Apply the current collection policy to cached imports as well, even if refreshing fails.
                .filter(o -> !automaticLidl(o) || PriceIngredientKeys.isMealIngredient(o.getIngredientKey()) && !overrides.contains(new SourceCard(o)))
                .filter(o -> !LidlCatalogStore.SOURCE_TYPE.equals(o.getSourceType()) || ocrEditions.isEmpty() || !ocrEditions.contains(sourcePath(o)))
                .map(this::view).toList();
    }
    private String sourcePath(StoreOffer offer) {
        return LidlCatalogStore.sourcePath(json.readValue(offer.getDocument(), Publish.class).sourceUrl());
    }
    private boolean automaticLidl(StoreOffer offer) {
        return Set.of(LidlCatalogStore.SOURCE_TYPE, LidlCatalogStore.OCR_SOURCE_TYPE).contains(offer.getSourceType());
    }
    Offer view(StoreOffer entity) {
        return new Offer(entity.getId(), entity.getVersion(), entity.isActive(), json.readValue(entity.getDocument(), Publish.class),
                automaticLidl(entity) ? LidlCatalogStore.SOURCE_TYPE : entity.getSourceType(), entity.getIngredientKey());
    }
    private void validateSource(Publish input) {
        try {
            URI uri = URI.create(input.sourceUrl());
            String host = input.store() == Store.LIDL ? "www.lidl.pl" : "www.biedronka.pl";
            if (!"https".equals(uri.getScheme()) || !host.equals(uri.getHost()) || uri.getUserInfo() != null
                    || (uri.getPort() != -1 && uri.getPort() != 443)) bad("Use an official HTTPS product or leaflet URL.");
        } catch (IllegalArgumentException ex) { bad("Invalid source URL."); }
    }
    private void bad(String message) { throw new AppException(message, HttpStatus.BAD_REQUEST); }
}
