package org.jakub.backendapi.services;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ObjectNode;

import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

class LidlAutomaticLeafletTest {
    private final JsonMapper json = JsonMapper.builder().build();
    private final LidlAutomaticLeaflet importer = new LidlAutomaticLeaflet();

    @Test
    void wrappedReferenceLabelCanContainTheSameCrossedOutPriceBetweenItsWords() {
        String card = """
                {"name":"Bułka wysokobiałkowa","page":2,"currency":"PLN","advertisedPrice":"1.26",
                 "quantity":{"amount":"80","unit":"g","meaning":"ADVERTISED_AMOUNT"},
                 "validity":{"from":"2026-11-30","to":"2026-12-02"},
                 "minimumItems":4,"multipleItems":4,"loyaltyRequired":false,"couponRequired":false,
                 "conditionsText":"Cena przed obniżką/cena poza 1,36 promocją: 1,36/szt. Przy zakupie 4 szt. lub wielokrotności 4 szt.",
                 "reviewReasons":[]}
                """;
        var batch = importer.parse(edition(card, 1).put("enhanced", true), Instant.parse("2026-12-01T10:00:00Z"));
        assertThat(batch.prices()).filteredOn(price -> price.variant().equals("regular")).singleElement()
                .satisfies(price -> assertThat(price.price()).isEqualByComparingTo("1.36"));
        var conflicting = importer.parse(edition(card.replace("poza 1,36", "poza 1,99"), 1).put("enhanced", true), Instant.parse("2026-12-01T10:00:00Z"));
        assertThat(conflicting.prices()).noneMatch(price -> price.variant().equals("regular"));
        var afterLabel = importer.parse(edition(card.replace("poza 1,36 promocją: 1,36", "poza promocją: 1,36 1,36"), 1).put("enhanced", true),
                Instant.parse("2026-12-01T10:00:00Z"));
        assertThat(afterLabel.prices()).filteredOn(price -> price.variant().equals("regular")).singleElement()
                .satisfies(price -> assertThat(price.price()).isEqualByComparingTo("1.36"));
    }

    @Test
    void validatorRequiresCouponFromTheRecordedOcrEvenIfTheBooleanIsMissing() {
        var batch = importer.parse(edition("""
                {"name":"PILOS Masło ekstra 83%","page":2,"currency":"PLN","advertisedPrice":"2.99",
                 "quantity":{"amount":"200","unit":"g","meaning":"ADVERTISED_AMOUNT"},
                 "validity":{"from":"2026-11-30","to":"2026-12-02"},
                 "minimumItems":1,"multipleItems":1,"loyaltyRequired":true,"couponRequired":false,
                 "conditionsText":"Tylko z Lidl Plus","reviewReasons":[],
                 "ocrEvidence":{"card":{"text":"200 g\\nAktywuj kupon"}}}
                """, 1), Instant.parse("2026-12-01T10:00:00Z"));
        assertThat(batch.prices()).singleElement().satisfies(price -> {
            assertThat(price.loyalty()).isTrue();
            assertThat(price.coupon()).isTrue();
        });
    }

    static ObjectNode decemberEdition(String edition) {
        var json = JsonMapper.builder().build();
        var document = (ObjectNode) json.readTree(LidlAutomaticLeafletTest.class
                .getResourceAsStream("/offers/lidl-december-reference.json")).path(edition);
        var extracts = document.remove("pages");
        var pages = document.putArray("pages");
        for (int page = 1; page <= document.path("summary").path("pages").intValue(); page++) pages.addObject().put("page", page);
        extracts.forEach(page -> pages.set(page.path("page").intValue() - 1, page));
        return document;
    }

    @Test
    void decemberLeafletsKeepTheVerifiedPriceBasisDatesAndExactBundle() {
        var prior = importer.parse(decemberEdition("prior"), Instant.parse("2026-12-03T10:00:00Z"));
        assertThat(prior.prices()).filteredOn(price -> price.weighted() && price.coupon()).singleElement()
                .satisfies(price -> assertThat(price.to()).isEqualTo("2026-12-06"));
        var batch = importer.parse(decemberEdition("current"), Instant.parse("2026-12-07T10:00:00Z"));
        var promotions = batch.prices().stream().filter(price -> price.variant().equals("promotion")).toList();
        assertThat(promotions).extracting(price -> price.ingredient().key())
                .containsExactlyInAnyOrder("milk", "pork-loin", "turkey-breast", "potato", "tomato");
        assertThat(promotions).filteredOn(price -> price.ingredient().key().equals("milk")).singleElement().satisfies(price -> {
            assertThat(price.to()).isEqualTo("2026-12-13");
            assertThat(price.amount()).isEqualByComparingTo("1000");
            assertThat(price.unit()).isEqualTo("ml");
            assertThat(price.price()).isEqualByComparingTo("1.99");
            assertThat(price.minimum()).isEqualTo(6);
            assertThat(price.multiple()).isEqualTo(6);
            assertThat(price.maximum()).isEqualTo(12);
        });
        assertThat(promotions).filteredOn(price -> price.weighted() && price.coupon()).hasSize(2).allSatisfy(price -> {
            assertThat(price.amount()).isEqualByComparingTo("1000");
            assertThat(price.maximumAmount()).isEqualByComparingTo("3000");
            assertThat(price.to()).isEqualTo("2026-12-09");
        });
        assertThat(promotions).filteredOn(price -> price.ingredient().key().equals("pork-loin")).singleElement()
                .satisfies(price -> assertThat(price.price()).isEqualByComparingTo("9.99"));
        assertThat(promotions).filteredOn(price -> price.ingredient().key().equals("turkey-breast")).singleElement()
                .satisfies(price -> assertThat(price.price()).isEqualByComparingTo("19.99"));
        assertThat(promotions).filteredOn(price -> price.ingredient().key().equals("potato")).singleElement().satisfies(price -> {
            assertThat(price.price()).isEqualByComparingTo("0.99");
            assertThat(price.weighted()).isTrue();
        });
        assertThat(promotions).filteredOn(price -> price.bundlePrice() != null).singleElement().satisfies(price -> {
            assertThat(price.bundlePrice()).isEqualByComparingTo("15.99");
            assertThat(price.amount()).isEqualByComparingTo("500");
            assertThat(price.maximum()).isEqualTo(2);
            assertThat(price.coupon()).isTrue();
        });
        var counts = batch.summary().diagnostics();
        assertThat(batch.summary().products() + counts.needsReview() + counts.rejected() + counts.duplicates())
                .isEqualTo(batch.summary().candidates());
    }

    @Test
    void importsClearCardsWithExactCouponAndPackageLimits() {
        var batch = importer.parse(edition("""
                {"name":"MLEKOVITA Mleko UHT 3,2% Twój Kubek","page":2,"currency":"PLN","advertisedPrice":"1.99",
                 "quantity":{"amount":"1000","unit":"ml","meaning":"ADVERTISED_AMOUNT"},
                 "validity":{"from":"2026-11-30","to":"2026-12-06"},
                 "loyaltyRequired":true,"couponRequired":true,"minimumItems":6,"multipleItems":6,"reviewReasons":[],
                 "conditionsText":"Cena poza promocją: 3,99/opak. Przy zakupie 6 opak. lub wielokrotności 6 opak. Limit: 12 opak. na kupon."},
                {"name":"Banany, luzem","page":2,"currency":"PLN","advertisedPrice":"3.49",
                 "quantity":{"amount":"1000","unit":"g","meaning":"WEIGHT_PRICE_BASIS"},
                 "validity":{"from":"2026-11-30","to":"2026-12-02"},
                 "loyaltyRequired":true,"couponRequired":true,"minimumItems":1,"multipleItems":1,"reviewReasons":[],
                 "conditionsText":"Cena poza promocją: 1 kg = 6,99. Limit: 2 kg na kupon."}
                """, 2), Instant.parse("2026-12-01T10:00:00Z"));

        assertThat(batch.reviewed()).isFalse();
        assertThat(batch.summary().products()).isEqualTo(2);
        assertThat(batch.prices()).hasSize(4);
        assertThat(batch.prices()).anySatisfy(price -> {
            assertThat(price.ingredient().key()).isEqualTo("milk");
            assertThat(price.price()).isEqualByComparingTo("1.99");
            assertThat(price.minimum()).isEqualTo(6);
            assertThat(price.multiple()).isEqualTo(6);
            assertThat(price.maximum()).isEqualTo(12);
            assertThat(price.coupon()).isTrue();
        }).anySatisfy(price -> {
            assertThat(price.ingredient().key()).isEqualTo("banana");
            assertThat(price.maximumAmount()).isEqualByComparingTo("2000");
        });
    }

    @Test
    void excludesExpiredComplexAndAmbiguousOffers() {
        var card = """
                {"name":"Borówki amerykańskie","page":2,"currency":"PLN","advertisedPrice":"19.99",
                 "quantity":{"amount":"400","unit":"g","meaning":"ADVERTISED_AMOUNT"},
                 "validity":{"from":"2026-11-30","to":"2026-12-02"},
                 "minimumItems":1,"multipleItems":1,"reviewReasons":[],"conditionsText":""}
                """;
        var batch = importer.parse(edition(String.join(",",
                card.replace("2026-12-02", "2026-11-30"),
                card.replace("\"conditionsText\":\"\"", "\"conditionsText\":\"1 + 1 gratis\""),
                card.replace("\"reviewReasons\":[]", "\"reviewReasons\":[\"AMBIGUOUS_LAYOUT\"]"),
                card, card.replace("19.99", "17.99")), 5), Instant.parse("2026-12-01T10:00:00Z"));

        assertThat(batch.prices()).isEmpty();
        assertThat(batch.summary().excludedReasons())
                .containsEntry("AMBIGUOUS_LAYOUT", 1).containsEntry("CONFLICTING_CARDS", 1);
    }

    @Test
    void importsExactFreePairPriceAndIgnoresUnverifiedVariants() {
        var card = """
                {"name":"Pomidory truskawkowe","page":2,"currency":"PLN","advertisedPrice":"2.49","freePairPrice":"4.99",
                 "quantity":{"amount":"500","unit":"g","meaning":"ADVERTISED_AMOUNT"},
                 "validity":{"from":"2026-11-30","to":"2026-12-02"},
                 "couponRequired":true,"minimumItems":2,"multipleItems":1,
                 "reviewReasons":["COMPLEX_PROMOTION","MULTIPLE_PRICES_FOR_NAME","PRICE_PRECEDES_NAME"],
                 "conditionsText":"Cena poza promocją: 4,99/opak. Cena za 1 opak. przy zakupie 2 opak.: 2,49/opak. Limit: 3 opak. gratis na kupon."}
                """;
        var batch = importer.parse(edition(String.join(",",
                card,
                card.replace("truskawkowe", "malinowe").replace("3 opak. gratis", "3 szt. gratis"),
                card.replace("truskawkowe", "fioletowe").replace("4.99", "4.98"),
                card.replace("truskawkowe", "koktajlowe").replace("Limit:", "Miksuj produkty. Limit:"),
                card.replace("truskawkowe", "karbowane").replace("PRICE_PRECEDES_NAME", "AMBIGUOUS_LAYOUT")), 5),
                Instant.parse("2026-12-01T10:00:00Z"));

        assertThat(batch.summary().products()).isEqualTo(1);
        assertThat(batch.prices()).filteredOn(price -> price.variant().equals("promotion")).singleElement().satisfies(price -> {
            assertThat(price.ingredient().key()).isEqualTo("tomato");
            assertThat(price.price()).isNull();
            assertThat(price.bundlePrice()).isEqualByComparingTo("4.99");
            assertThat(price.bundleSize()).isEqualTo(2);
            assertThat(price.minimum()).isEqualTo(2);
            assertThat(price.multiple()).isEqualTo(2);
            assertThat(price.maximum()).isEqualTo(6);
            assertThat(price.coupon()).isTrue();
        });
        assertThat(batch.prices()).filteredOn(price -> price.variant().equals("regular")).singleElement()
                .satisfies(price -> assertThat(price.price()).isEqualByComparingTo("4.99"));
    }

    @Test
    void doesNotUseKiloReferencePriceForOneHundredGrams() {
        var batch = importer.parse(edition("""
                {"name":"Imbir, luzem","page":2,"currency":"PLN","advertisedPrice":"1.69",
                 "quantity":{"amount":"100","unit":"g","meaning":"WEIGHT_PRICE_BASIS"},
                 "validity":{"from":"2026-11-30","to":"2026-12-02"},
                 "minimumItems":1,"multipleItems":1,"reviewReasons":[],
                 "conditionsText":"Cena poza promocją: 1 kg = 24,90."}
                """, 1), Instant.parse("2026-12-01T10:00:00Z"));

        assertThat(batch.prices()).singleElement().satisfies(price -> {
            assertThat(price.variant()).isEqualTo("promotion");
            assertThat(price.price()).isEqualByComparingTo("1.69");
        });
    }

    @Test
    void importsRecoveredButterAndFixedWeightSalamiWithTheirPurchaseMinimums() {
        var batch = importer.parse(edition("""
                {"name":"PILOS Masło 82% Mleczna Krowa","page":2,"currency":"PLN","advertisedPrice":"2.99",
                 "quantity":{"amount":"200","unit":"g","meaning":"ADVERTISED_AMOUNT"},
                 "validity":{"from":"2026-11-30","to":"2026-11-30"},
                 "couponRequired":true,"minimumItems":3,"multipleItems":1,"reviewReasons":[],
                 "conditionsText":"Cena poza promocją: 4,99/opak. Cena za 1 opak. przy zakupie 3 opak. Limit: 3 opak. na kupon."},
                {"name":"PIKOK Salami","page":2,"currency":"PLN","advertisedPrice":"3.99",
                 "quantity":{"amount":"100","unit":"g","meaning":"ADVERTISED_AMOUNT"},
                 "validity":{"from":"2026-11-30","to":"2026-12-02"},
                 "minimumItems":2,"multipleItems":2,"reviewReasons":[],
                 "conditionsText":"Cena poza promocją: 5,25/opak. Cena za 1 opak. przy zakupie 2 opak. lub wielokrotności 2 opak."}
                """, 2), Instant.parse("2026-11-30T10:00:00Z"));

        assertThat(batch.prices()).filteredOn(price -> price.variant().equals("promotion"))
                .anySatisfy(price -> {
                    assertThat(price.ingredient().key()).isEqualTo("butter");
                    assertThat(price.minimum()).isEqualTo(3);
                    assertThat(price.maximum()).isEqualTo(3);
                    assertThat(price.coupon()).isTrue();
                }).anySatisfy(price -> {
                    assertThat(price.ingredient().key()).isEqualTo("salami");
                    assertThat(price.amount()).isEqualByComparingTo("100");
                    assertThat(price.ingredient().weighted()).isFalse();
                    assertThat(price.multiple()).isEqualTo(2);
                });
    }

    @Test
    void importsVerifiedBakeryAndFixedPackMeatCardsFromTheDecemberLeaflet() throws Exception {
        try (var source = getClass().getResourceAsStream("/offers/lidl-2026-12-03-packaged-cards.json")) {
            var batch = importer.parse(json.readTree(source), Instant.parse("2026-12-05T07:00:00Z"));
            var promotions = batch.prices().stream().filter(price -> price.variant().equals("promotion")).toList();
            assertThat(promotions).extracting(price -> price.ingredient().key()).containsExactlyInAnyOrder(
                    "provita-roll", "sourdough-roll", "poznan-roll", "skyr-roll", "olive-oil-roll", "milk-roll",
                    "mustard-bread", "pork-shoulder-belly-mince", "black-forest-ham", "ham-frankfurter", "parma-ham");
            assertThat(promotions).anySatisfy(price -> {
                assertThat(price.ingredient().key()).isEqualTo("poznan-roll");
                assertThat(price.price()).isEqualByComparingTo("0.79");
                assertThat(price.amount()).isEqualByComparingTo("95");
                assertThat(price.minimum()).isEqualTo(6);
                assertThat(price.multiple()).isEqualTo(6);
            }).anySatisfy(price -> {
                assertThat(price.ingredient().key()).isEqualTo("pork-shoulder-belly-mince");
                assertThat(price.price()).isEqualByComparingTo("9.99");
                assertThat(price.amount()).isEqualByComparingTo("500");
                assertThat(price.maximum()).isEqualTo(4);
                assertThat(price.ingredient().weighted()).isFalse();
            });
        }
    }

    private ObjectNode edition(String rows, int count) {
        return (ObjectNode) json.readTree("""
                {"source":{"title":"30.11","offerStartDate":"2026-11-30",
                 "flyerUrlAbsolute":"https://www.lidl.pl/l/pl/gazetki/gazetka-30-11-pon-kw49/ar/0"},
                 "pdfSha256":"%s","pages":[{},{}],"summary":{"pages":2,"candidates":%d},
                 "measurement":{"totalSeconds":0.0,"cacheHit":false},"offers":[%s]}
                """.formatted("9".repeat(64), count, rows));
    }
}
