package org.jakub.backendapi.services;

import org.jakub.backendapi.dto.RecipeDto;
import org.jakub.backendapi.dto.RecipeIssueDto;
import org.jakub.backendapi.exceptions.AppException;
import org.springframework.http.HttpStatus;
import tools.jackson.databind.JsonNode;
import java.text.Normalizer;
import java.util.*;
import java.util.regex.Pattern;

/** Conservative, local checks: uncertainty never triggers a paid review. */
public final class RecipeConsistency {
    private RecipeConsistency() {}
    private static final tools.jackson.databind.ObjectMapper JSON = new tools.jackson.databind.ObjectMapper();
    private record Food(String pl, String en, String pattern) {}
    private static final List<Food> FOODS = List.of(
        new Food("kurczak", "chicken", "kurcz\\p{L}*|chicken"),
        new Food("wołowina", "beef", "wolow\\p{L}*|beef"),
        new Food("wieprzowina", "pork", "wieprz\\p{L}*|pork"),
        new Food("tofu", "tofu", "tofu"),
        new Food("ryż", "rice", "ryz\\p{L}*|rice"),
        new Food("makaron", "pasta", "makaron\\p{L}*|pasta|spaghetti|penne|fusilli"),
        new Food("jajka", "eggs", "jaj\\p{L}*|eggs?"),
        new Food("mleko", "milk", "mlek\\p{L}*|milk"),
        new Food("masło", "butter", "masl\\p{L}*|butter"),
        new Food("jogurt", "yogurt", "jogurt\\p{L}*|yogh?urt"),
        new Food("ziemniaki", "potatoes", "ziemniak\\p{L}*|potato(?:es)?"),
        new Food("cebula", "onion", "cebul\\p{L}*|onions?"),
        new Food("czosnek", "garlic", "czosn\\p{L}*|garlic"),
        new Food("pomidory", "tomatoes", "pomidor\\p{L}*|tomato(?:es)?"),
        new Food("mozzarella", "mozzarella", "mozzarell\\p{L}*"),
        new Food("łosoś", "salmon", "losos\\p{L}*|salmon"));

    private static String text(String value) {
        return Normalizer.normalize(value == null ? "" : value.toLowerCase(Locale.ROOT).replace('ł','l'), Normalizer.Form.NFD)
            .replaceAll("\\p{M}", "");
    }
    private static boolean contains(String haystack, String expression) {
        return Pattern.compile("(?<!\\p{L})(?:" + expression + ")(?!\\p{L})").matcher(haystack).find();
    }
    public static List<RecipeIssueDto> inspect(JsonNode recipe, String locale) {
        boolean pl = "pl".equals(locale);
        List<RecipeIssueDto> result = new ArrayList<>();
        StringBuilder ingredients = new StringBuilder(), steps = new StringBuilder();
        recipe.path("ingredients").forEach(i -> ingredients.append(' ').append(text(i.path("name").asText())));
        recipe.path("instructions").forEach(i -> steps.append(' ').append(text(i.asText())));
        for (Food food : FOODS) {
            String positiveSteps = steps.toString().replaceAll("(?i)(?:bez|without)\\s+(?:" + food.pattern() + ")", "");
            if (contains(positiveSteps, food.pattern()) && !contains(ingredients.toString(), food.pattern())) {
                String name = pl ? food.pl() : food.en();
                result.add(new RecipeIssueDto("ERROR", "UNLISTED_INGREDIENT", name, pl
                    ? "Instrukcja wymaga składnika, którego nie ma na liście: " + name + "."
                    : "Instructions use an ingredient missing from the list: " + name + "."));
            }
        }
        for (JsonNode ingredient : recipe.path("ingredients")) {
            double perServing = ingredient.path("amount").asDouble() / Math.max(1, recipe.path("servings").asInt(1));
            String name = ingredient.path("name").asText();
            String unit = ingredient.path("unit").asText();
            if ("g".equals(unit) && (contains(text(name), "sol\\p{L}*|salt") && perServing > 5
                    || contains(text(name), "chili|chilli|pieprz\\p{L}*|black\\s+pepper|ground\\s+pepper") && perServing > 8))
                result.add(new RecipeIssueDto("WARNING", "CHECK_AMOUNT", name, pl
                    ? "Sprawdź ilość składnika: " + name + "."
                    : "Check the amount of " + name + "."));
        }
        if (contains(steps.toString(), "piecz(?:emy|esz|cie|one|ony|ona)?|upiecz\\p{L}*|bake|roast")
                && !Pattern.compile("\\d+\\s*(?:°|stopni|degrees?|[cCfF]\\b)").matcher(steps).find())
            result.add(new RecipeIssueDto("WARNING", "CHECK_TEMPERATURE", null, pl
                ? "Sprawdź temperaturę pieczenia — nie podano jej w instrukcji."
                : "Check the oven temperature; it is missing from the instructions."));
        return List.copyOf(result);
    }
    public static void requireConsistent(JsonNode recipe, String locale, HttpStatus status) {
        inspect(recipe, locale).stream().filter(i -> i.severity().equals("ERROR")).findFirst()
            .ifPresent(i -> { throw new AppException("Recipe consistency: " + i.message(), status); });
    }
    public static void requireConsistent(RecipeDto recipe, HttpStatus status) {
        requireConsistent(JSON.valueToTree(recipe), recipe.getLocale().name(), status);
    }
    public static void annotate(RecipeDto recipe) { annotate(recipe, JSON); }
    public static void invalidateStaleNutrition(RecipeDto before, RecipeDto after) {
        if (before == null || before.getNutrition() == null || !Objects.equals(before.getNutrition(), after.getNutrition())) return;
        boolean proportional = before.getIngredients().size() == after.getIngredients().size();
        if (proportional) for (int index=0; index<before.getIngredients().size(); index++) {
            var old=before.getIngredients().get(index);var next=after.getIngredients().get(index);
            if (!old.getName().equalsIgnoreCase(next.getName()) || !old.getUnit().equalsIgnoreCase(next.getUnit())
                    || Math.abs(old.getAmount()/Math.max(1,before.getServings())-next.getAmount()/Math.max(1,after.getServings()))>1e-8) {
                proportional=false;break;
            }
        }
        if (!proportional) after.setNutrition(null);
    }
    public static void annotate(RecipeDto recipe, tools.jackson.databind.ObjectMapper json) {
        recipe.setConsistencyIssues(inspect(json.valueToTree(recipe), recipe.getLocale().name()));
    }
}
