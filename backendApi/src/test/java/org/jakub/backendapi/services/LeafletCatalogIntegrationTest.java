package org.jakub.backendapi.services;

import org.jakub.backendapi.dto.*;
import org.jakub.backendapi.dto.MealPlanDto.*;
import org.jakub.backendapi.entities.*;
import org.jakub.backendapi.entities.Enums.*;
import org.jakub.backendapi.repositories.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;
import java.time.*;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;

@org.springframework.context.annotation.Import(org.jakub.backendapi.OffersEnabledTestConfiguration.class)
@SpringBootTest(properties = {"spring.datasource.url=jdbc:h2:mem:leaflet-catalog-it",
        "security.jwt.token.secret-key=leaflet-catalog-test-secret-key-at-least-32-characters",
        "posthog.enabled=false", "spring.jpa.show-sql=false", "app.planner.jobs-enabled=false",
        "app.offers.lidl-price-import-enabled=true", "app.offers.lidl-leaflet-mode=LEGACY",
        "app.offers.initial-delay-ms=86400000"})
class LeafletCatalogIntegrationTest {
    @Autowired LidlPriceCatalogService catalog;
    @Autowired LidlCatalogStore store;
    @Autowired StoreOfferService offers;
    @Autowired StoreOfferRepository repository;
    @Autowired IngredientRepository ingredients;
    @Autowired OfferFeatureService feature;
    @Autowired OfferSourceRunRepository runs;
    @Autowired MealPlanService plans;
    @Autowired MealPlanPricingService pricing;
    @Autowired MealPlanCandidateService candidates;
    @Autowired UserRepository users;
    @Autowired ObjectMapper json;
    @MockitoBean LidlLeafletImportService source;
    private final LocalDate today = LocalDate.now(ZoneId.of("Europe/Warsaw"));
    @BeforeEach void setup() throws Exception {
        runs.deleteAll(); repository.deleteAll();
        var fixture = json.readTree(getClass().getResourceAsStream("/offers/lidl-full-leaflet-reviewed.json"));
        long shift = ChronoUnit.DAYS.between(LocalDate.of(2026, 11, 11), today);
        for (var row : fixture.path("applicationOffers")) {
            for (String field : List.of("validFrom", "validTo"))
                ((ObjectNode) row).put(field, LocalDate.parse(row.path(field).asText()).plusDays(shift).toString());
        }
        var parser = new LidlLeafletImportService(json, true, "unused", "/tmp/unused");
        when(source.enabled()).thenReturn(true);
        when(source.fetch(anyBoolean())).thenReturn(parser.parse(fixture, Instant.now()));
    }
    @Test void fullLeafletFeedsTheSamePlannerAndQuoteWithoutRoundingTheFreeItemBundle() {
        var imported = catalog.refresh(true);
        assertThat(imported.status()).isEqualTo("LIVE_LEAFLET_REVIEWED");
        assertThat(imported.published()).isEqualTo(85); assertThat(imported.leaflet().products()).isEqualTo(50);
        catalog.refresh(true); assertThat(repository.count()).isEqualTo(85);
        verify(source, times(1)).fetch(true);
        var available = offers.eligible(Set.of(Store.LIDL), today.plusDays(1), Instant.now());
        assertThat(available).anyMatch(o -> "chicken-mince".equals(o.ingredientKey()));
        assertThat(available).anyMatch(o -> "split-peas".equals(o.ingredientKey()));
        var coupon = available.stream().filter(o -> o.details().productName().equals("Kaki") && o.details().bundlePrice() != null).findFirst().orElseThrow();
        var user = new User(); user.setEmail(UUID.randomUUID()+"@example.com"); user.setRole(Role.USER); users.saveAndFlush(user);
        var settings = new Create(UUID.randomUUID(), today.plusDays(1), 1, 2, Set.of(MealType.DINNER), Set.of(Store.LIDL), null,
                "pl", 45, PlanningMode.DEALS, BudgetMode.NONE,
                new ShoppingOptions(today.plusDays(1), 1, Set.of(Store.LIDL), Set.of(), Set.of(), false));
        assertThat(candidates.deals(user.getEmail(), settings)).noneMatch(o -> o.id().equals(coupon.id()));
        var plan = plans.create(user.getEmail(), settings); var slot = plan.plan().slots().get(0); var request = UUID.randomUUID();
        var work = plans.beginGeneration(user.getEmail(), plan.id(), slot.id(), new Generate(plan.version(), request));
        var recipe = new RecipeDto(null, "Kontrola dokładnej ceny zestawu", List.of(new RecipeIngredientDto("kaki", 2, "pcs")),
                List.of("Pokrój owoce."), "Kontrola ceny", "5 min", 2); recipe.setLocale(ContentLocale.pl);
        plan = plans.finishGeneration(user.getEmail(), plan.id(), slot.id(), request, work.view().version(), recipe);
        var cardOnly = pricing.preview(user.getEmail(), plan.id(), new StoreOfferDto.QuoteRequest(plan.version(), today.plusDays(1), Set.of(Store.LIDL)));
        assertThat(cardOnly.baskets().get(0).knownTotal()).isEqualByComparingTo("9.98");
        var confirmed = pricing.preview(user.getEmail(), plan.id(), new StoreOfferDto.QuoteRequest(plan.version(), today.plusDays(1), Set.of(Store.LIDL), Set.of(coupon.id())));
        assertThat(confirmed.baskets().get(0).knownTotal()).isEqualByComparingTo("4.99");
        assertThat(confirmed.sources().get(0).status()).isEqualTo("LIVE_LEAFLET_REVIEWED");
    }
    @Test void planningRevalidatesTheLeafletAndReusesTheRecentResult() {
        var old = Instant.now().minusSeconds(600);
        store.save(List.of(), 0, false, old, "LIVE_LEAFLET_REVIEWED", null);

        catalog.ensureFresh(Set.of(Store.LIDL), true);
        catalog.ensureFresh(Set.of(Store.LIDL), true);

        org.awaitility.Awaitility.await().atMost(java.time.Duration.ofSeconds(5)).untilAsserted(() -> {
            assertThat(store.latest().fetchedAt()).isAfter(old);
            assertThat(catalog.status(Set.of(Store.LIDL), today).get(0).status()).isEqualTo("LIVE_LEAFLET_REVIEWED");
        });
        catalog.ensureFresh(Set.of(Store.LIDL), true);
        verify(source, times(1)).fetch(true);
        assertThat(offers.eligible(Set.of(Store.LIDL), today.plusDays(1), Instant.now())).isNotEmpty();
    }
    @Test void failedOrChangedLeafletPreservesTheLastValidCatalogAndReportsFailure() {
        catalog.refresh(true); var ids = repository.findAll().stream().map(StoreOffer::getId).toList(); runs.deleteAll();
        when(source.fetch(true)).thenThrow(new IllegalStateException("UNREVIEWED_LEAFLET"));
        assertThat(catalog.refresh(true).status()).isEqualTo("LIVE_LEAFLET_REVIEW_REQUIRED");
        assertThat(repository.findAll()).extracting(StoreOffer::getId).containsExactlyInAnyOrderElementsOf(ids);
        assertThat(offers.eligible(Set.of(Store.LIDL), today.plusDays(1), Instant.now())).isNotEmpty();
    }

    @Test void retiredSourceReportsExpiryAndPreservesSavedPrices() {
        catalog.refresh(true);
        var savedIds = offers.eligible(Set.of(Store.LIDL), today.plusDays(1), Instant.now()).stream()
                .map(StoreOfferDto.Offer::id).toList();
        assertThat(savedIds).isNotEmpty();
        runs.deleteAll();
        when(source.fetch(true)).thenThrow(new IllegalStateException("LEAFLET_SOURCE_RETIRED"));

        assertThat(catalog.refresh(true).status()).isEqualTo("LIVE_LEAFLET_EXPIRED");
        assertThat(offers.eligible(Set.of(Store.LIDL), today.plusDays(1), Instant.now()))
                .extracting(StoreOfferDto.Offer::id).containsExactlyInAnyOrderElementsOf(savedIds);
    }

    @Test void requestsShareTheWorkerAndReadTheSavedCatalogDuringRefresh() throws Exception {
        var started = new CountDownLatch(1);
        var finish = new CountDownLatch(1);
        var batch = source.fetch(true);
        clearInvocations(source);
        when(source.fetch(true)).thenAnswer(call -> {
            started.countDown();
            if (!finish.await(5, TimeUnit.SECONDS)) throw new IllegalStateException("Test did not release import");
            return batch;
        });
        try {
            catalog.requestRefresh(true);
            assertThat(started.await(5, TimeUnit.SECONDS)).isTrue();
            catalog.requestRefresh(true);
            assertThat(catalog.status(Set.of(Store.LIDL), today)).singleElement()
                    .satisfies(status -> assertThat(status.status()).isEqualTo("LIVE_REFRESHING"));
            assertThat(offers.eligible(Set.of(Store.LIDL), today, Instant.now())).isEmpty();
        } finally {
            finish.countDown();
        }
        org.awaitility.Awaitility.await().atMost(Duration.ofSeconds(5)).untilAsserted(() ->
                assertThat(catalog.status(Set.of(Store.LIDL), today).get(0).status()).isEqualTo("LIVE_LEAFLET_REVIEWED"));
        verify(source, times(1)).fetch(true);
    }

    @Test void decemberMeatAndBundleReachTheSameCatalogAndQuote() throws Exception {
        var batch = decemberAtToday("current");
        when(source.fetch(anyBoolean())).thenReturn(batch);
        catalog.refresh(true);
        var saved = offers.eligible(Set.of(Store.LIDL), today, Instant.now());
        var pork = saved.stream().filter(offer -> "pork-loin".equals(offer.ingredientKey()) && offer.details().couponRequired())
                .findFirst().orElseThrow();
        var tomatoes = saved.stream().filter(offer -> "tomato".equals(offer.ingredientKey()) && offer.details().couponRequired())
                .findFirst().orElseThrow();
        var user = new User(); user.setEmail(UUID.randomUUID() + "@example.com"); user.setRole(Role.USER); users.saveAndFlush(user);
        var settings = new Create(UUID.randomUUID(), today, 1, 2, Set.of(MealType.DINNER), Set.of(Store.LIDL), null,
                "pl", 45, PlanningMode.PRACTICAL, BudgetMode.NONE, null);
        var plan = plans.create(user.getEmail(), settings);
        var slot = plan.plan().slots().get(0);
        var request = UUID.randomUUID();
        var work = plans.beginGeneration(user.getEmail(), plan.id(), slot.id(), new Generate(plan.version(), request));
        var recipe = new RecipeDto(null, "Schab z pomidorami", List.of(new RecipeIngredientDto("schab bez kości", 600, "g"),
                new RecipeIngredientDto("pomidory", 1000, "g")), List.of("Upiecz mięso."), "Kontrola cen", "30 min", 2);
        recipe.setLocale(ContentLocale.pl);
        plan = plans.finishGeneration(user.getEmail(), plan.id(), slot.id(), request, work.view().version(), recipe);
        var regular = pricing.preview(user.getEmail(), plan.id(), new StoreOfferDto.QuoteRequest(plan.version(), today, Set.of(Store.LIDL)));
        assertThat(regular.baskets().get(0).knownTotal()).isEqualByComparingTo("41.55");
        var promotion = pricing.preview(user.getEmail(), plan.id(),
                new StoreOfferDto.QuoteRequest(plan.version(), today, Set.of(Store.LIDL), Set.of(pork.id(), tomatoes.id())));
        assertThat(promotion.baskets().get(0).knownTotal()).isEqualByComparingTo("21.98");
        assertThat(promotion.baskets().get(0).items()).anySatisfy(item -> {
            assertThat(item.offer().ingredientKey()).isEqualTo("pork-loin");
            assertThat(item.cost()).isEqualByComparingTo("5.99");
            assertThat(item.purchasedAmount()).isEqualByComparingTo("600");
        });
    }

    @Test void onlyACompleteReplacementOfTheSameEditionWithdrawsMissingRows() {
        var older = decemberAtToday("current");
        var milk = older.prices().stream().filter(p -> p.ingredient().key().equals("milk")).toList();
        Instant original = Instant.now().minusSeconds(3600).truncatedTo(ChronoUnit.MICROS);
        var previous = store.save(milk, milk.size(), true, original, "LIVE_LEAFLET_AUTOMATIC", older.summary());
        assertThat(previous.published()).isPositive();
        var next = decemberAtToday("prior");
        store.save(next.prices(), next.summary().candidates(), true, Instant.now(), "LIVE_LEAFLET_AUTOMATIC", next.summary());
        assertThat(repository.findAll().stream().filter(o -> "milk".equals(o.getIngredientKey())))
                .allSatisfy(o -> { assertThat(o.isActive()).isTrue(); assertThat(o.getVerifiedAt()).isEqualTo(original); });
        store.save(List.of(), 0, false, Instant.now(), "LIVE_LEAFLET_PARTIAL", older.summary());
        assertThat(repository.findAll().stream().filter(o -> "milk".equals(o.getIngredientKey()))).allMatch(StoreOffer::isActive);
        store.save(List.of(), 0, true, Instant.now(), "LIVE_LEAFLET_AUTOMATIC", older.summary());
        assertThat(repository.findAll().stream().filter(o -> "milk".equals(o.getIngredientKey()))).noneMatch(StoreOffer::isActive);
    }

    @Test void legacyPricesSurvivePublishingTheSameEditionWithOcr() {
        var batch = decemberAtToday("current");
        store.save(batch.prices(), batch.summary().candidates(), true, Instant.now(), "LIVE_LEAFLET_AUTOMATIC", batch.summary(), "LEGACY");
        var legacy = offers.eligible(Set.of(Store.LIDL), today, Instant.now()).stream().map(StoreOfferDto.Offer::id).toList();
        assertThat(legacy).isNotEmpty();
        store.save(batch.prices(), batch.summary().candidates(), true, Instant.now(), "LIVE_LEAFLET_AUTOMATIC", batch.summary(), "PUBLISH");
        var enhanced = new StoreOfferService(repository, ingredients, json, feature, LidlPriceCatalogService.LeafletMode.PUBLISH, true);
        assertThat(enhanced.eligible(Set.of(Store.LIDL), today, Instant.now())).hasSize(legacy.size())
                .noneMatch(offer -> legacy.contains(offer.id()));
        assertThat(offers.eligible(Set.of(Store.LIDL), today, Instant.now())).extracting(StoreOfferDto.Offer::id)
                .containsExactlyInAnyOrderElementsOf(legacy);
    }

    @Test void expiredCorrectionStillBlocksTheSameAutomaticCardAfterRefresh() {
        var batch = decemberAtToday("current");
        var milk = batch.prices().stream().filter(p -> p.ingredient().key().equals("milk")).toList();
        Instant now = Instant.now();
        store.save(milk, milk.size(), true, now.minus(Duration.ofHours(1)), "LIVE_LEAFLET_AUTOMATIC", batch.summary(), "PUBLISH");
        var enhanced = new StoreOfferService(repository, ingredients, json, feature, LidlPriceCatalogService.LeafletMode.PUBLISH, true);
        var automatic = repository.findBySourceType(LidlCatalogStore.OCR_SOURCE_TYPE).get(0);
        ObjectNode details = (ObjectNode) json.readTree(automatic.getDocument());
        details.put("packagePrice", 2.49).put("verifiedAt", now.minus(Duration.ofHours(47)).toString());
        UUID reviewedId = UUID.randomUUID();
        offers.publish(reviewedId, json.treeToValue(details, StoreOfferDto.Publish.class));
        var reviewed = repository.findById(reviewedId).orElseThrow();
        reviewed.setSourceType(LidlCatalogStore.REVIEW_SOURCE_TYPE);
        reviewed.setSourceRevision(automatic.getSourceRevision());
        reviewed.setSourceCardKey(automatic.getSourceCardKey());
        repository.saveAndFlush(reviewed);
        store.save(milk, milk.size(), true, now, "LIVE_LEAFLET_AUTOMATIC", batch.summary(), "PUBLISH");
        assertThat(enhanced.eligible(Set.of(Store.LIDL), today, now)).extracting(StoreOfferDto.Offer::id).containsExactly(reviewedId);
        assertThat(enhanced.eligible(Set.of(Store.LIDL), today, now.plus(Duration.ofHours(2)))).isEmpty();
        offers.withdraw(reviewedId, repository.findById(reviewedId).orElseThrow().getVersion());
        assertThat(enhanced.eligible(Set.of(Store.LIDL), today, now)).isEmpty();
    }

    @Test void ocrReplacementHidesLegacyPricesEvenOnDaysWithNoEligibleOcrPrice() {
        var batch = decemberAtToday("current");
        var legacyPrice = batch.prices().stream().filter(p -> !p.from().isAfter(today) && p.to().isAfter(today)).findFirst().orElseThrow();
        var ocrPrice = new LidlPriceParser.Price(legacyPrice.productId(), legacyPrice.variant(), legacyPrice.title(),
                legacyPrice.ingredient(), legacyPrice.amount(), legacyPrice.unit(), legacyPrice.price(), legacyPrice.minimum(),
                legacyPrice.multiple(), legacyPrice.maximum(), legacyPrice.maximumAmount(), legacyPrice.loyalty(), legacyPrice.coupon(),
                today, today, legacyPrice.sourceUrl(), legacyPrice.conditions(), legacyPrice.bundlePrice(), legacyPrice.bundleSize(), legacyPrice.weighted());
        Instant now = Instant.now();
        store.save(List.of(legacyPrice), 1, true, now, "LIVE_LEAFLET_AUTOMATIC", batch.summary(), "LEGACY");
        store.save(List.of(ocrPrice), 1, true, now, "LIVE_LEAFLET_AUTOMATIC", batch.summary(), "PUBLISH");

        var enhanced = new StoreOfferService(repository, ingredients, json, feature, LidlPriceCatalogService.LeafletMode.PUBLISH, true);
        assertThat(enhanced.eligible(Set.of(Store.LIDL), today, now)).hasSize(1);
        assertThat(enhanced.eligible(Set.of(Store.LIDL), today.plusDays(1), now)).isEmpty();
        assertThat(offers.eligible(Set.of(Store.LIDL), today.plusDays(1), now)).hasSize(1);
    }

    private LidlLeafletImportService.Batch decemberAtToday(String edition) {
        var fixture = LidlAutomaticLeafletTest.decemberEdition(edition);
        var metadata = (ObjectNode) fixture.path("source");
        long shift = ChronoUnit.DAYS.between(LocalDate.parse(metadata.path("offerStartDate").asText()), today);
        metadata.put("offerStartDate", today.toString());
        for (var row : fixture.path("offers")) {
            var validity = (ObjectNode) row.path("validity");
            for (String field : List.of("from", "to")) {
                validity.put(field, LocalDate.parse(validity.path(field).asText()).plusDays(shift).toString());
            }
        }
        return new LidlAutomaticLeaflet().parse(fixture, Instant.now());
    }

    @Test void replacedReviewedLeafletFeedsACompleteThreeIngredientQuote() throws Exception {
        var fixture = json.readTree(getClass().getResourceAsStream("/offers/lidl-full-leaflet-reviewed-v2.json"));
        long shift = ChronoUnit.DAYS.between(LocalDate.of(2026,11,12),today);
        for (var row : fixture.path("applicationOffers")) for (String field : List.of("validFrom","validTo"))
            ((ObjectNode)row).put(field,LocalDate.parse(row.path(field).asText()).plusDays(shift).toString());
        var parser = new LidlLeafletImportService(json,true,"unused","/tmp/unused");
        when(source.fetch(anyBoolean())).thenReturn(parser.parse(fixture,Instant.now()));
        var imported = catalog.refresh(true);
        assertThat(imported.status()).isEqualTo("LIVE_LEAFLET_REVIEWED");
        assertThat(imported.leaflet().products()).isEqualTo(48);
        assertThat(imported.leaflet().pages()).isEqualTo(98);
        var user = new User();user.setEmail(UUID.randomUUID()+"@example.com");user.setRole(Role.USER);users.saveAndFlush(user);
        var settings = new Create(UUID.randomUUID(),today.plusDays(1),1,2,Set.of(MealType.DINNER),Set.of(Store.LIDL),null,"pl",45,
                PlanningMode.PRACTICAL,BudgetMode.NONE,new ShoppingOptions(today,1,Set.of(),Set.of(),Set.of(),false));
        var plan = plans.create(user.getEmail(),settings);var slot=plan.plan().slots().get(0);var request=UUID.randomUUID();
        var work=plans.beginGeneration(user.getEmail(),plan.id(),slot.id(),new Generate(plan.version(),request));
        var recipe=new RecipeDto(null,"Dynia z awokado",List.of(new RecipeIngredientDto("awokado",750,"g"),
                new RecipeIngredientDto("dynia hokkaido",1200,"g"),new RecipeIngredientDto("ogórek",1,"pcs")),
                List.of("Upiecz dynię i podaj z warzywami."),"Kontrola aktualnej wyceny","30 min",2);
        recipe.setLocale(ContentLocale.pl);
        plan=plans.finishGeneration(user.getEmail(),plan.id(),slot.id(),request,work.view().version(),recipe);
        var quote=pricing.preview(user.getEmail(),plan.id(),new StoreOfferDto.QuoteRequest(plan.version(),today,Set.of()));
        assertThat(quote.sources().get(0).status()).isEqualTo("LIVE_LEAFLET_REVIEWED");
        assertThat(quote.baskets().get(0).pricedItems()).isEqualTo(3);
        assertThat(quote.baskets().get(0).missingItems()).isZero();
        assertThat(quote.baskets().get(0).knownTotal()).isEqualByComparingTo("24.76");
    }
}
