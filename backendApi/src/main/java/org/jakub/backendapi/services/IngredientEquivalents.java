package org.jakub.backendapi.services;

import java.util.HashMap;
import java.util.Map;

/** Reviewed bilingual equivalents only; no substring, preparation or density guesses. */
public final class IngredientEquivalents {
    private IngredientEquivalents() {}
    private record Entry(String key, String pl, String en) {}
    private static final Map<String, Entry> ALIASES = new HashMap<>();
    static {
        add("salt", "sól", "salt");
        add("black-pepper", "czarny pieprz", "black pepper", "pieprz czarny");
        add("pepper", "pieprz", "pepper");
        add("olive-oil", "oliwa z oliwek", "olive oil", "oliwa");
        add("oil", "olej", "oil");
        add("garlic", "czosnek", "garlic");
        // A counted clove is not a counted bulb. Their amounts must stay separate.
        add("garlic-clove", "ząbek czosnku", "garlic clove", "ząbki czosnku", "garlic cloves");
        add("fresh-basil", "świeża bazylia", "fresh basil", "świeże liście bazylii", "fresh basil leaves");
        add("dried-oregano", "suszone oregano", "dried oregano");
        add("balsamic-vinegar", "ocet balsamiczny", "balsamic vinegar");
        add("maple-syrup", "syrop klonowy", "maple syrup");
        add("firm-tofu", "twarde tofu", "firm tofu");
        add("rice", "ryż", "rice");
        add("tomato", "pomidor", "tomato", "pomidory", "tomatoes");
        add("zucchini", "cukinia", "zucchini", "courgette");
        add("butternut-squash", "dynia piżmowa", "butternut squash");
        add("avocado", "awokado", "avocado", "avocados");
        add("orange", "pomarańcza", "orange", "pomarańcze", "oranges");
        add("yellow-melon", "melon żółty", "yellow melon");
        add("dark-grapes", "winogrona ciemne", "dark grapes");
    }
    private static void add(String key, String pl, String en, String... aliases) {
        Entry entry = new Entry(key, pl, en);
        ALIASES.put(PriceIngredientKeys.normalize(pl), entry);
        ALIASES.put(PriceIngredientKeys.normalize(en), entry);
        for (String alias : aliases) ALIASES.put(PriceIngredientKeys.normalize(alias), entry);
    }
    private static Entry equivalent(String name, IngredientNormalizationService.Resolution resolution) {
        if (resolution.status() == IngredientNormalizationService.Status.AMBIGUOUS) return null;
        Entry raw = ALIASES.get(PriceIngredientKeys.normalize(name));
        Entry resolved = resolution.isResolved() ? ALIASES.get(PriceIngredientKeys.normalize(resolution.ingredient().getName())) : null;
        if (raw != null && resolved != null && !raw.key().equals(resolved.key())) return null;
        return resolved == null ? raw : resolved;
    }
    public static String identity(String name, IngredientNormalizationService.Resolution resolution, String canonicalName) {
        Entry entry = equivalent(name, resolution);
        if (entry != null) return "equivalent:" + entry.key();
        return resolution.isResolved() ? "id:" + resolution.ingredient().getId() : "name:" + canonicalName;
    }
    public static String displayName(String name, IngredientNormalizationService.Resolution resolution, String locale) {
        Entry entry = equivalent(name, resolution);
        return entry == null ? name : "en".equalsIgnoreCase(locale) ? entry.en() : entry.pl();
    }
}
