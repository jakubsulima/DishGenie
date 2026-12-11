package org.jakub.backendapi.services;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import tools.jackson.databind.json.JsonMapper;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;

@EnabledIfEnvironmentVariable(named = "LIDL_LEAFLET_AUDIT_DIR", matches = ".+")
class LidlLeafletCoverageTest {
    private static final Pattern QUANTITY = Pattern.compile("(\\d+)(w|g|ml|pcs)");
    private static final Pattern PAGE = Pattern.compile("str\\. (\\d+)\\.");
    private static final Set<String> CATEGORIES = Set.of("DAIRY", "FRUIT", "MEAT_FISH", "VEGETABLES");
    private final JsonMapper json = JsonMapper.builder().build();

    @Test
    void editionOfDecember3MatchesTheVisualReference() throws Exception {
        compare("03", "prior", "ae6ec3d40b49fdbd804a6126f0c925341d361be99136aaeb22ca1b46226cbee3",
                Set.of(2, 3, 4, 5, 6, 7, 8, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 34, 35, 36, 37, 38, 39, 40, 60, 61, 62, 63));
    }

    @Test
    void editionOfDecember7MatchesTheVisualReference() throws Exception {
        compare("07", "current", "d02727dec2942eb5f137d46b42740025681553f8dcb76bf1deae991e110c8080",
                Set.of(4, 5, 6, 7, 8, 9, 10, 11, 12, 32, 33, 34, 35, 36, 37, 42, 43, 44, 45, 46, 47, 48, 49, 50));
    }

    @Test
    void editionOfDecember10MatchesTheDatedMealIngredientReference() throws Exception {
        compare("10", "latest", "1bb6f5880791b650c43c681a6256efe14ef954e4bfd3eef687569af2ef7c894a",
                Set.of(2, 3, 6, 7, 8, 9, 10, 11, 12, 13, 14, 16, 41, 42, 43, 44, 45, 46, 47, 48,
                        51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 85, 86, 88, 90),
                Set.of("DAIRY", "FRUIT", "MEAT_FISH", "VEGETABLES", "DRY", "OTHER"));
    }

    private void compare(String day, String edition, String hash, Set<Integer> pages) throws Exception {
        compare(day, edition, hash, pages, CATEGORIES);
    }

    private void compare(String day, String edition, String hash, Set<Integer> pages, Set<String> categories) throws Exception {
        var root = Path.of(System.getenv("LIDL_LEAFLET_AUDIT_DIR"));
        var result = json.readTree(root.resolve(edition).resolve("offers.json").toFile());
        assertThat(result.path("enhanced").asBoolean()).isTrue();
        assertThat(result.path("pdfSha256").asText()).isEqualTo(hash);
        var imported = new LidlAutomaticLeaflet().parse(result, Instant.parse("2026-12-" + day + "T10:00:00Z"));
        assertThat(imported.partial()).isFalse();
        assertThat(result.path("measurement").path("paidModelApiCalls").intValue()).isZero();
        var reference = new HashSet<CommercialTerms>();
        try (var source = getClass().getResourceAsStream("/offers/lidl-december-audit-" + day + ".txt");
             var reader = new BufferedReader(new InputStreamReader(source, StandardCharsets.UTF_8))) {
            for (var line : reader.lines().toList()) {
                var cell = line.split("\\|", -1);
                assertThat(pages).contains(Integer.parseInt(cell[0]));
                assertThat(reference.add(CommercialTerms.fromAudit(cell))).as("Unique visual reference for %s", cell[1]).isTrue();
            }
        }
        Map<String, BigDecimal> regularPrices = imported.prices().stream().filter(p -> p.variant().equals("regular"))
                .collect(Collectors.toMap(LidlPriceParser.Price::productId, LidlPriceParser.Price::price));
        var matched = new HashSet<CommercialTerms>();
        var incorrect = new ArrayList<CommercialTerms>();
        for (var price : imported.prices()) {
            if (!price.variant().equals("promotion") || !categories.contains(price.ingredient().category())) continue;
            var actual = CommercialTerms.fromImport(price, regularPrices.get(price.productId()));
            if (reference.contains(actual)) {
                matched.add(actual);
            } else {
                var page = PAGE.matcher(price.conditions());
                if (page.find() && pages.contains(Integer.parseInt(page.group(1)))) incorrect.add(actual);
            }
        }
        var missing = reference.stream().filter(row -> !matched.contains(row)).map(CommercialTerms::title).sorted().toList();
        var counts = new TreeMap<String, String>();
        for (String category : categories) {
            long total = reference.stream().filter(row -> row.category().equals(category)).count();
            long exact = matched.stream().filter(row -> row.category().equals(category)).count();
            counts.put(category, exact + "/" + total);
        }
        System.out.printf("%s: %d/%d exact, %d incorrect. Categories: %s. Missing: %s%n",
                edition, matched.size(), reference.size(), incorrect.size(), counts, missing);
        assertThat(reference).hasSizeGreaterThanOrEqualTo(30);
        assertThat(incorrect).as("Every automatically accepted card on the audited pages").isEmpty();
        assertThat(matched.size() * 100).as("At least 80%% of the visual sample. Missing: %s", missing)
                .isGreaterThanOrEqualTo(reference.size() * 80);
    }

    private record CommercialTerms(String title, String category, LocalDate from, LocalDate to, BigDecimal amount, String unit, boolean weighted,
                                   BigDecimal price, BigDecimal bundle, Integer bundleSize, BigDecimal regular,
                                   int minimum, int multiple, Integer maxPackages, BigDecimal maxWeight, boolean loyalty, boolean coupon) {
        private static CommercialTerms fromAudit(String[] cell) {
            var dates = cell[2].split("-");
            var quantity = QUANTITY.matcher(cell[3]);
            if (!quantity.matches()) throw new IllegalArgumentException(cell[3]);
            boolean weighted = quantity.group(2).equals("w");
            boolean bundle = cell[4].endsWith("+");
            return new CommercialTerms(cell[1], cell[10], date(dates[0]), date(dates[1]), decimal(quantity.group(1)),
                    weighted ? "g" : quantity.group(2), weighted, bundle ? null : decimal(cell[4]),
                    bundle ? decimal(cell[4].substring(0, cell[4].length() - 1)) : null, bundle ? 2 : null,
                    decimal(cell[5]), Integer.parseInt(cell[7]), Integer.parseInt(cell[8]),
                    weighted || cell[9].isEmpty() ? null : Integer.valueOf(cell[9]), weighted ? decimal(cell[9]) : null,
                    !cell[6].equals("N"), cell[6].equals("C"));
        }

        private static CommercialTerms fromImport(LidlPriceParser.Price price, BigDecimal regular) {
            return new CommercialTerms(price.title(), price.ingredient().category(), price.from(), price.to(), normalize(price.amount()), price.unit(), price.weighted(),
                    normalize(price.price()), normalize(price.bundlePrice()), price.bundleSize(), normalize(regular),
                    price.minimum(), price.multiple(), price.maximum(), normalize(price.maximumAmount()), price.loyalty(), price.coupon());
        }

        private static LocalDate date(String day) { return LocalDate.parse((day.equals("30") ? "2026-11-" : "2026-12-") + day); }
        private static BigDecimal decimal(String value) { return value.isEmpty() ? null : normalize(new BigDecimal(value)); }
        private static BigDecimal normalize(BigDecimal value) { return value == null ? null : value.stripTrailingZeros(); }
    }
}
