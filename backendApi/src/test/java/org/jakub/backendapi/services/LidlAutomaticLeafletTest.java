package org.jakub.backendapi.services;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

class LidlAutomaticLeafletTest {
    private final JsonMapper json = JsonMapper.builder().build();
    private final LidlAutomaticLeaflet importer = new LidlAutomaticLeaflet();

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

    private JsonNode edition(String rows, int count) {
        return json.readTree("""
                {"source":{"title":"30.11","offerStartDate":"2026-11-30",
                 "flyerUrlAbsolute":"https://www.lidl.pl/l/pl/gazetki/gazetka-30-11-pon-kw49/ar/0"},
                 "pdfSha256":"%s","pages":[{},{}],"summary":{"pages":2,"candidates":%d},
                 "measurement":{"totalSeconds":0.0,"cacheHit":false},"offers":[%s]}
                """.formatted("9".repeat(64), count, rows));
    }
}
