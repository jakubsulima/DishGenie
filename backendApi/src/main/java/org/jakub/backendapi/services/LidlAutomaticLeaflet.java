package org.jakub.backendapi.services;

import org.jakub.backendapi.dto.OfferImportDto.Candidate;
import org.jakub.backendapi.dto.StoreOfferDto.LeafletDiagnostics;
import org.jakub.backendapi.dto.StoreOfferDto.LeafletSummary;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.JsonNodeFactory;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/** Maps only unambiguous leaflet cards and known meal ingredients into the price catalog. */
final class LidlAutomaticLeaflet {
    private static final Pattern UNHANDLED = Pattern.compile(
            "gratis|miksuj|mieszaj|drugi|druga|trzeci|trzecia|najtańsz|tańszy produkt|wybrane produkty|kaucj|do wyczerpania|w wybranych|(?:tylko|oferta) w sklepach|wartość (?:paragonu|zakupów)|kupon indywidualny|\\(cid:");
    private static final Pattern MINIMUM = Pattern.compile("przy zakupie (\\d+)\\b");
    private static final Pattern MULTIPLE = Pattern.compile("wielokrot(?:ności|ność) (\\d+)\\b");
    private static final Pattern LIMIT = Pattern.compile("limit:\\s*(\\d+(?:[,.]\\d+)?)\\s*(kg|g|opak\\.|szt\\.) na (?:kupon|paragon|ofertę)(?!\\p{L})");
    private static final Pattern FREE_PAIR_LIMIT = Pattern.compile("limit:\\s*(\\d+) (opak\\.|szt\\.) gratis na kupon\\b");
    private static final Pattern FREE_PAIR_UNIT_PRICE = Pattern.compile(
            "cena za 1 (opak\\.|szt\\.) przy zakupie 2 \\1:\\s*(\\d+[,.]\\d{2})/\\1");
    private static final Pattern WEIGHTED_REGULAR = Pattern.compile(
            "cena poza promocją:\\s*(?:\\d+[,.]\\d{2}\\*\\s+)?(\\d+(?:[,.]\\d+)?)\\s*(kg|g)\\s*=\\s*(\\d+[,.]\\d{2})(?![\\d/])");
    private static final Pattern WEIGHTED_REGULAR_PER_UNIT = Pattern.compile(
            "cena poza promocją:\\s*(\\d+[,.]\\d{2})/(\\d+(?:[,.]\\d+)?)\\s*(kg|g)\\b");
    private static final Pattern REGULAR_WITH_UNIT = Pattern.compile("cena poza promocją:\\s*(\\d+[,.]\\d{2})/(opak\\.|szt\\.)");
    private static final Pattern INTERRUPTED_REGULAR_WITH_UNIT = Pattern.compile(
            "cena poza (\\d+[,.]\\d{2}) promocją:\\s*(\\d+[,.]\\d{2})/(?:opak\\.|szt\\.)");
    private static final Pattern REPEATED_REGULAR_WITH_UNIT = Pattern.compile(
            "cena poza promocją:\\s*(\\d+[,.]\\d{2})\\s+(\\d+[,.]\\d{2})/(?:opak\\.|szt\\.)");
    private static final Set<String> FREE_PAIR_LAYOUT_FLAGS = Set.of("COMPLEX_PROMOTION", "MULTIPLE_PRICES_FOR_NAME", "PRICE_PRECEDES_NAME");
    private static final ZoneId WARSAW = ZoneId.of("Europe/Warsaw");

    private record ProductKey(String title, BigDecimal amount, String unit, LocalDate from, LocalDate to, boolean weighted) {}
    private record Terms(BigDecimal price, BigDecimal regularPrice, int minimum, int multiple,
                         Integer maximum, BigDecimal maximumAmount, boolean loyalty, boolean coupon,
                         BigDecimal bundlePrice, Integer bundleSize) {}
    private record Card(String title, PriceIngredientKeys.Product ingredient, ProductKey key, Terms terms, int page, JsonNode evidence) {}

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
        boolean enhanced = result.path("enhanced").asBoolean();
        Map<ProductKey, List<Card>> grouped = new LinkedHashMap<>();
        var review = new ArrayList<Candidate>();
        var reasons = new LinkedHashMap<String, Integer>();
        int needsReview = 0;
        int rejected = 0;
        int duplicates = 0;
        for (var row : rows) {
            if (enhanced && row.path("priceRole").asText().equals("BUNDLE_REFERENCE")) {
                duplicates++;
                continue;
            }
            var flags = row.path("reviewReasons");
            if (enhanced && (row.path("category").asText().matches("NON_FOOD|SWEETS_SNACKS|DRINKS|READY_MEALS")
                    || flags.valueStream().anyMatch(flag -> flag.asText().matches("COVER_TEASER|STRUCK_PRICE")))) {
                rejected++;
                flags.forEach(flag -> reasons.merge(flag.asText(), 1, Integer::sum));
                if (flags.isEmpty()) reasons.merge("OUT_OF_SCOPE", 1, Integer::sum);
                continue;
            }
            if (!flags.isArray() || flags.valueStream().anyMatch(flag -> !row.has("freePairPrice")
                    || !FREE_PAIR_LAYOUT_FLAGS.contains(flag.asText()))) {
                flags.forEach(flag -> reasons.merge(flag.asText(), 1, Integer::sum));
                if (enhanced) review.add(candidate(result, row, sourceUrl, "EXTRACTION_FLAGS"));
                needsReview++;
                continue;
            }

            var card = card(row, editionStart, today, pages, enhanced);
            if (card == null) {
                reasons.merge("UNSUPPORTED_CARD", 1, Integer::sum);
                if (enhanced) review.add(candidate(result, row, sourceUrl, "UNSUPPORTED_CARD"));
                needsReview++;
                continue;
            }
            grouped.computeIfAbsent(card.key(), ignored -> new ArrayList<>()).add(card);
        }
        var accepted = new ArrayList<Card>();
        for (var group : grouped.values()) {
            Card first = group.get(0);
            if (group.stream().anyMatch(card -> !card.terms().equals(first.terms()))) {
                reasons.merge("CONFLICTING_CARDS", 1, Integer::sum);
                needsReview += group.size();
                if (enhanced) group.forEach(card -> review.add(candidate(result, card.evidence(), sourceUrl, "CONFLICTING_CARDS")));
            } else {
                accepted.add(first);
                duplicates += group.size() - 1;
            }
        }
        if (enhanced) for (var page : result.path("pages")) {
            if (page.has("unmatchedOcr")) review.add(candidate(result, page, sourceUrl, "OCR_PAGE_UNMATCHED"));
        }

        var prices = new ArrayList<LidlPriceParser.Price>();
        for (var card : accepted) {
            var key = card.key();
            var terms = card.terms();
            String productId = "leaflet:" + hash.substring(0, 16) + ":" + key.title() + ":" + key.amount() + ":" + key.unit()
                    + (enhanced ? ":" + key.weighted() : "");
            String conditions = "Gazetka Lidla, str. " + card.page() + ".";
            String promotionConditions = terms.bundleSize() == null ? conditions : conditions + " 1+1 gratis.";
            prices.add(new LidlPriceParser.Price(productId + ":" + key.from() + ":" + key.to(), "promotion",
                    card.title(), card.ingredient(), key.amount(), key.unit(), terms.price(), terms.minimum(),
                    terms.multiple(), terms.maximum(), terms.maximumAmount(), terms.loyalty(), terms.coupon(),
                    key.from(), key.to(), sourceUrl, promotionConditions, terms.bundlePrice(), terms.bundleSize(), key.weighted()));
            if (terms.regularPrice() != null) {
                prices.add(new LidlPriceParser.Price(productId + ":" + key.from() + ":" + key.to(), "regular",
                        card.title(), card.ingredient(), key.amount(), key.unit(), terms.regularPrice(),
                        1, 1, null, null, false, false, key.from(), key.to(), sourceUrl,
                        conditions + " Cena poza promocją podana przez sklep.", null, null, key.weighted()));
            }
        }
        var measurement = result.path("measurement");
        var diagnostics = new LeafletDiagnostics(summary.path("priceAnchors").asInt(0), needsReview, rejected, duplicates,
                measurement.path("ocrPages").valueStream().map(JsonNode::intValue).toList(), measurement.path("ocrCalls").asInt(0),
                measurement.path("ocrCacheHits").asInt(0), measurement.path("extractionSeconds").asDouble(0),
                measurement.path("ocrSeconds").asDouble(0), measurement.path("partialReason").asText(null));
        var info = new LeafletSummary(source.path("title").asText(), sourceUrl, hash, editionStart,
                pages, rows.size(), 0, accepted.size(), prices.size(), Map.copyOf(reasons),
                measurement.path("totalSeconds").doubleValue(), "0.00", measurement.path("cacheHit").asBoolean(), diagnostics);
        return new LidlLeafletImportService.Batch(List.copyOf(prices), info, false, List.copyOf(review));
    }

    private Candidate candidate(JsonNode result, JsonNode row, String sourceUrl, String reason) {
        int page = row.path("page").intValue();
        var evidence = JsonNodeFactory.instance.objectNode();
        evidence.put("edition", result.path("source").path("title").asText());
        evidence.put("pdfSha256", result.path("pdfSha256").asText());
        evidence.put("page", page);
        evidence.put("reason", reason);
        for (String field : List.of("name", "advertisedPrice", "freePairPrice", "bbox", "priceBbox", "pageHeader", "sectionText",
                "native", "ocrEvidence", "unmatchedOcr", "quantity", "validity", "reviewReasons")) {
            if (row.has(field)) evidence.set(field, row.get(field));
        }
        var bounds = row.path("bbox");
        if (row.has("freePairPrice") && bounds.size() == 4 && row.path("priceBbox").size() == 4) {
            double right = Math.max(bounds.get(2).doubleValue(), row.path("priceBbox").get(2).doubleValue() + 8);
            evidence.putArray("bbox").add(bounds.get(0).doubleValue()).add(bounds.get(1).doubleValue()).add(right).add(bounds.get(3).doubleValue());
        }
        String identity = row.path("id").asText("page-" + page);
        return new Candidate("s. " + page + " · " + identity, sourceUrl, evidence.toString());
    }

    private Card card(JsonNode row, LocalDate editionStart, LocalDate today, int pages, boolean enhanced) {
        String title = row.path("name").asText();
        int page = row.path("page").intValue();
        var ingredient = enhanced ? PriceIngredientKeys.leafletProduct(title) : PriceIngredientKeys.product(title);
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
            boolean weighted = enhanced ? quantity.path("meaning").asText().equals("WEIGHT_PRICE_BASIS") : ingredient.weighted();
            String meaning = weighted ? "WEIGHT_PRICE_BASIS" : "ADVERTISED_AMOUNT";
            if (!quantity.path("meaning").asText().equals(meaning) || !List.of("g", "ml", "pcs").contains(unit)
                    || weighted && !unit.equals("g") || amount.signum() <= 0
                    || amount.scale() > (unit.equals("pcs") ? 0 : 3)
                    || amount.compareTo(BigDecimal.valueOf(1_000_000)) > 0) return null;

            Terms terms = terms(row, weighted, amount);
            return terms == null ? null : new Card(title, ingredient,
                    new ProductKey(PriceIngredientKeys.normalize(title), amount, unit, from, to, weighted), terms, page, row);
        } catch (IllegalArgumentException | java.time.DateTimeException invalid) {
            return null;
        }
    }

    private Terms terms(JsonNode row, boolean weighted, BigDecimal amount) {
        String text = row.path("conditionsText").asText().toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
        if (!row.path("currency").asText().equals("PLN")) return null;

        int minimum = row.path("minimumItems").intValue();
        int multiple = row.path("multipleItems").intValue();
        if (minimum < 1 || minimum > 1000 || multiple < 1 || multiple > 1000
                || !consistentCount(MINIMUM, text, minimum) || !consistentCount(MULTIPLE, text, multiple)
                || text.contains("wielokrot") && !MULTIPLE.matcher(text).find()) return null;
        String ocrText = row.path("ocrEvidence").path("card").path("text").asText().toLowerCase(Locale.ROOT);
        // A coupon observed in either source is still mandatory when other fields came from the PDF.
        boolean coupon = row.path("couponRequired").asBoolean() || text.contains("kupon") || ocrText.contains("kupon");
        if (row.has("freePairPrice")) return freePair(row, weighted, text, minimum, multiple, coupon);
        if (UNHANDLED.matcher(text).find()) return null;
        if (UNHANDLED.matcher(ocrText).find()) return null;
        if (weighted && (minimum != 1 || multiple != 1)) return null;

        Integer maximum = null;
        BigDecimal maximumAmount = null;
        var limit = LIMIT.matcher(text);
        if (limit.find()) {
            BigDecimal value = decimal(limit.group(1));
            if (value.signum() <= 0 || value.compareTo(BigDecimal.valueOf(1000)) > 0) return null;
            boolean weightLimit = Set.of("kg", "g").contains(limit.group(2));
            if (weightLimit && weighted) {
                maximumAmount = limit.group(2).equals("kg") ? value.movePointRight(3) : value;
                if (maximumAmount.scale() > 3) return null;
            } else if (!weightLimit && !weighted && value.scale() <= 0) {
                maximum = value.intValueExact();
                if (maximum < ((minimum + multiple - 1) / multiple) * multiple) return null;
            } else {
                return null;
            }
            if (text.indexOf("limit") != text.lastIndexOf("limit")) return null;
        } else if (text.contains("limit")) {
            return null;
        }

        boolean loyalty = coupon || row.path("loyaltyRequired").asBoolean() || ocrText.contains("lidl plus") || ocrText.contains("aplikacj");
        if (!loyalty && (text.contains("zeskanuj") || text.contains("lidl plus"))) return null;
        BigDecimal price = money(row.path("advertisedPrice").asText());
        BigDecimal reference = regularPrice(text, weighted, amount);
        return new Terms(price, reference != null && reference.compareTo(price) > 0 ? reference : null,
                minimum, multiple, maximum, maximumAmount, loyalty, coupon, null, null);
    }

    private BigDecimal regularPrice(String text, boolean weighted, BigDecimal amount) {
        if (!weighted) {
            var regular = REGULAR_WITH_UNIT.matcher(text);
            if (regular.find()) return money(regular.group(1));
            for (var pattern : List.of(INTERRUPTED_REGULAR_WITH_UNIT, REPEATED_REGULAR_WITH_UNIT)) {
                var interrupted = pattern.matcher(text);
                if (interrupted.find() && money(interrupted.group(1)).compareTo(money(interrupted.group(2))) == 0)
                    return money(interrupted.group(2));
            }
            return null;
        }
        var regular = WEIGHTED_REGULAR.matcher(text);
        if (regular.find()) return grams(regular.group(1), regular.group(2)).compareTo(amount) == 0 ? money(regular.group(3)) : null;
        var perUnit = WEIGHTED_REGULAR_PER_UNIT.matcher(text);
        return perUnit.find() && grams(perUnit.group(2), perUnit.group(3)).compareTo(amount) == 0 ? money(perUnit.group(1)) : null;
    }

    private BigDecimal grams(String value, String unit) {
        BigDecimal basis = decimal(value);
        return unit.equals("kg") ? basis.movePointRight(3) : basis;
    }

    private Terms freePair(JsonNode row, boolean weighted, String text, int minimum, int multiple, boolean coupon) {
        if (weighted || minimum != 2 || multiple > 2 || !coupon) return null;
        var limit = FREE_PAIR_LIMIT.matcher(text);
        var regular = REGULAR_WITH_UNIT.matcher(text);
        var effective = FREE_PAIR_UNIT_PRICE.matcher(text);
        if (!limit.find() || !regular.find() || !effective.find()
                || !limit.group(2).equals(regular.group(2)) || !limit.group(2).equals(effective.group(1))) return null;

        int freeItems = Integer.parseInt(limit.group(1));
        String otherTerms = limit.replaceFirst("");
        if (freeItems < 1 || freeItems > 500 || otherTerms.contains("limit") || UNHANDLED.matcher(otherTerms).find()) return null;

        BigDecimal bundle = money(row.path("freePairPrice").asText());
        BigDecimal advertised = money(row.path("advertisedPrice").asText());
        if (bundle.compareTo(money(regular.group(1))) != 0
                || advertised.compareTo(money(effective.group(2))) != 0
                || advertised.compareTo(bundle.divide(BigDecimal.valueOf(2), 2, RoundingMode.DOWN)) != 0) return null;
        return new Terms(null, bundle, 2, 2, freeItems * 2, null, true, true, bundle, 2);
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
