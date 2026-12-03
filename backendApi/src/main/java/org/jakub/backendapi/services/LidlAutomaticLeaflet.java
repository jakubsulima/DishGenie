package org.jakub.backendapi.services;

import org.jakub.backendapi.dto.StoreOfferDto.LeafletSummary;
import tools.jackson.databind.JsonNode;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/** Maps only unambiguous leaflet cards and known meal ingredients into the price catalog. */
final class LidlAutomaticLeaflet {
    private static final Pattern UNHANDLED = Pattern.compile(
            "gratis|miksuj|mieszaj|drugi|druga|trzeci|trzecia|najtańsz|tańszy produkt|wybrane produkty|kaucj|do wyczerpania|w wybranych|(?:tylko|oferta) w sklepach|\\(cid:");
    private static final Pattern MINIMUM = Pattern.compile("przy zakupie (\\d+)\\b");
    private static final Pattern MULTIPLE = Pattern.compile("wielokrot(?:ności|ność) (\\d+)\\b");
    private static final Pattern LIMIT = Pattern.compile("limit:\\s*(\\d+(?:[,.]\\d+)?)\\s*(kg|opak\\.|szt\\.) na (?:kupon|paragon)\\b");
    private static final Pattern REGULAR = Pattern.compile("cena poza promocją:\\s*(?:1 kg =\\s*)?(\\d+[,.]\\d{2})(?![\\d/])");
    private static final Pattern REGULAR_WITH_UNIT = Pattern.compile("cena poza promocją:\\s*(\\d+[,.]\\d{2})/(?:opak\\.|szt\\.)");
    private static final ZoneId WARSAW = ZoneId.of("Europe/Warsaw");

    private record ProductKey(String title, BigDecimal amount, String unit, LocalDate from, LocalDate to) {}
    private record Terms(BigDecimal price, BigDecimal regularPrice, int minimum, int multiple,
                         Integer maximum, BigDecimal maximumAmount, boolean loyalty, boolean coupon) {}
    private record Card(String title, PriceIngredientKeys.Product ingredient, ProductKey key, Terms terms, int page) {}

    LidlLeafletImportService.Batch parse(JsonNode result, Instant fetchedAt) {
        String sourceUrl = LidlLeafletImportService.sourceUrl(result);
        var source = result.path("source");
        var summary = result.path("summary");
        var rows = result.path("offers");
        int pages = summary.path("pages").intValue();
        String hash = result.path("pdfSha256").asText();
        if (pages < 1 || pages > 200 || pages != result.path("pages").size()
                || !rows.isArray() || rows.size() != summary.path("candidates").intValue()
                || !hash.matches("[a-f0-9]{64}")) {
            throw new IllegalStateException("LEAFLET_INCOMPLETE_EXTRACTION");
        }
        LocalDate editionStart = LocalDate.parse(source.path("offerStartDate").asText());
        LocalDate today = fetchedAt.atZone(WARSAW).toLocalDate();
        Map<ProductKey, Card> accepted = new LinkedHashMap<>();
        var conflicts = new HashSet<ProductKey>();
        var reasons = new LinkedHashMap<String, Integer>();
        for (var row : rows) {
            var flags = row.path("reviewReasons");
            if (!flags.isArray() || !flags.isEmpty()) {
                flags.forEach(flag -> reasons.merge(flag.asText(), 1, Integer::sum));
                continue;
            }

            var card = card(row, editionStart, today, pages);
            if (card == null) {
                reasons.merge("UNSUPPORTED_CARD", 1, Integer::sum);
                continue;
            }

            var previous = accepted.putIfAbsent(card.key(), card);
            if (previous != null && !previous.terms().equals(card.terms())) {
                conflicts.add(card.key());
            }
        }
        conflicts.forEach(accepted::remove);
        if (!conflicts.isEmpty()) reasons.put("CONFLICTING_CARDS", conflicts.size());

        var prices = new ArrayList<LidlPriceParser.Price>();
        for (var card : accepted.values()) {
            var key = card.key();
            var terms = card.terms();
            String productId = "leaflet:" + hash.substring(0, 16) + ":" + key.title() + ":" + key.amount() + ":" + key.unit();
            String conditions = "Gazetka Lidla, str. " + card.page() + ".";
            prices.add(new LidlPriceParser.Price(productId + ":" + key.from() + ":" + key.to(), "promotion",
                    card.title(), card.ingredient(), key.amount(), key.unit(), terms.price(), terms.minimum(),
                    terms.multiple(), terms.maximum(), terms.maximumAmount(), terms.loyalty(), terms.coupon(),
                    key.from(), key.to(), sourceUrl, conditions));
            if (terms.regularPrice() != null) {
                prices.add(new LidlPriceParser.Price(productId + ":" + key.from() + ":" + key.to(), "regular",
                        card.title(), card.ingredient(), key.amount(), key.unit(), terms.regularPrice(),
                        1, 1, null, null, false, false, key.from(), key.to(), sourceUrl,
                        conditions + " Cena poza promocją podana przez sklep."));
            }
        }
        var measurement = result.path("measurement");
        var info = new LeafletSummary(source.path("title").asText(), sourceUrl, hash, editionStart,
                pages, rows.size(), 0, accepted.size(), prices.size(), Map.copyOf(reasons),
                measurement.path("totalSeconds").doubleValue(), "0.00", measurement.path("cacheHit").asBoolean());
        return new LidlLeafletImportService.Batch(List.copyOf(prices), info, false);
    }

    private Card card(JsonNode row, LocalDate editionStart, LocalDate today, int pages) {
        String title = row.path("name").asText();
        int page = row.path("page").intValue();
        var ingredient = PriceIngredientKeys.product(title);
        if (ingredient == null || page < 2 || page > pages || title.length() > 200) return null;

        var validity = row.path("validity");
        var quantity = row.path("quantity");
        String unit = quantity.path("unit").asText();
        try {
            LocalDate from = LocalDate.parse(validity.path("from").asText());
            LocalDate to = LocalDate.parse(validity.path("to").asText());
            if (to.isBefore(from) || to.isBefore(today) || from.isAfter(today.plusDays(7))
                    || from.isBefore(editionStart.minusDays(31)) || to.isAfter(editionStart.plusDays(31))) return null;

            var amount = decimal(quantity.path("amount").asText());
            String meaning = ingredient.weighted() ? "WEIGHT_PRICE_BASIS" : "ADVERTISED_AMOUNT";
            if (!quantity.path("meaning").asText().equals(meaning) || !List.of("g", "ml", "pcs").contains(unit)
                    || ingredient.weighted() && !unit.equals("g") || amount.signum() <= 0
                    || amount.scale() > (unit.equals("pcs") ? 0 : 3)
                    || amount.compareTo(BigDecimal.valueOf(1_000_000)) > 0) return null;

            Terms terms = terms(row, ingredient, amount);
            return terms == null ? null : new Card(title, ingredient,
                    new ProductKey(PriceIngredientKeys.normalize(title), amount, unit, from, to), terms, page);
        } catch (IllegalArgumentException | java.time.DateTimeException invalid) {
            return null;
        }
    }

    private Terms terms(JsonNode row, PriceIngredientKeys.Product ingredient, BigDecimal amount) {
        String text = row.path("conditionsText").asText().toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
        if (!row.path("currency").asText().equals("PLN") || UNHANDLED.matcher(text).find()) return null;

        int minimum = row.path("minimumItems").intValue();
        int multiple = row.path("multipleItems").intValue();
        if (minimum < 1 || minimum > 1000 || multiple < 1 || multiple > 1000
                || !consistentCount(MINIMUM, text, minimum) || !consistentCount(MULTIPLE, text, multiple)
                || text.contains("wielokrot") && !MULTIPLE.matcher(text).find()) return null;
        if (ingredient.weighted() && (minimum != 1 || multiple != 1)) return null;

        Integer maximum = null;
        BigDecimal maximumAmount = null;
        var limit = LIMIT.matcher(text);
        if (limit.find()) {
            BigDecimal value = decimal(limit.group(1));
            if (value.signum() <= 0 || value.compareTo(BigDecimal.valueOf(1000)) > 0) return null;
            if (limit.group(2).equals("kg") && ingredient.weighted()) {
                maximumAmount = value.multiply(BigDecimal.valueOf(1000));
                if (maximumAmount.compareTo(amount) < 0 || maximumAmount.scale() > 3) return null;
            } else if (!limit.group(2).equals("kg") && !ingredient.weighted() && value.scale() <= 0) {
                maximum = value.intValueExact();
                if (maximum < ((minimum + multiple - 1) / multiple) * multiple) return null;
            } else {
                return null;
            }
            if (text.indexOf("limit") != text.lastIndexOf("limit")) return null;
        } else if (text.contains("limit")) {
            return null;
        }

        boolean coupon = row.path("couponRequired").asBoolean();
        boolean loyalty = coupon || row.path("loyaltyRequired").asBoolean();
        if (!loyalty && (text.contains("zeskanuj") || text.contains("lidl plus"))) return null;
        BigDecimal price = money(row.path("advertisedPrice").asText());
        var regular = (ingredient.weighted() ? REGULAR : REGULAR_WITH_UNIT).matcher(text);
        BigDecimal reference = regular.find() ? money(regular.group(1)) : null;
        return new Terms(price, reference != null && reference.compareTo(price) > 0 ? reference : null,
                minimum, multiple, maximum, maximumAmount, loyalty, coupon);
    }

    private boolean consistentCount(Pattern pattern, String text, int expected) {
        var matcher = pattern.matcher(text);
        if (!matcher.find()) return expected == 1;
        do {
            if (Integer.parseInt(matcher.group(1)) != expected) return false;
        } while (matcher.find());
        return true;
    }

    private BigDecimal decimal(String value) {
        return new BigDecimal(value.replace(',', '.')).stripTrailingZeros();
    }

    private BigDecimal money(String value) {
        var number = decimal(value);
        if (number.signum() <= 0 || number.scale() > 2 || number.compareTo(BigDecimal.valueOf(100_000)) > 0) {
            throw new IllegalArgumentException("Invalid price");
        }
        return number;
    }
}
