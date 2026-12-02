package org.jakub.backendapi.services;

import org.jakub.backendapi.dto.*;
import org.jakub.backendapi.dto.MealPlanDto.*;
import org.jakub.backendapi.entities.*;
import org.jakub.backendapi.entities.Enums.Unit;
import org.jakub.backendapi.entities.Enums.QuantityAccuracy;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import java.time.LocalDate;
import java.util.*;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class PlanIngredientAggregationServiceTest {
    private final IngredientNormalizationService names = mock(IngredientNormalizationService.class);
    private final PlanIngredientAggregationService service = new PlanIngredientAggregationService(
            new UnitConversionService(), names, new ServingScalingService());
    private final LocalDate day = LocalDate.of(2026, 10, 29);

    @BeforeEach
    void names() {
        when(names.resolve(anyString(), anyString())).thenAnswer(call -> new IngredientNormalizationService.Resolution(
                IngredientNormalizationService.Status.UNRESOLVED, null, call.getArgument(0), List.of()));
        when(names.canonicalName(anyString())).thenAnswer(call -> ((String) call.getArgument(0)).trim().toLowerCase(Locale.ROOT));
    }

    @Test
    void usesEachRecipeLanguageWhenOnlyPartOfAnEnglishPlanHasBeenTranslated() {
        var ingredient = new Ingredient(42L, "ryż", List.of());
        var found = new IngredientNormalizationService.Resolution(IngredientNormalizationService.Status.ALIAS, ingredient, "ryż", List.of());
        when(names.resolve("ziarno ryżowe", "pl")).thenReturn(found);
        when(names.resolve("rice grains", "en")).thenReturn(found);
        var polish = slot(day, 100, "g", 2); polish.recipe().setLocale(org.jakub.backendapi.entities.Enums.ContentLocale.pl);
        polish.recipe().setIngredients(List.of(new RecipeIngredientDto("ziarno ryżowe", 100, "g")));
        var english = slot(day.plusDays(1), 200, "g", 2); english.recipe().setLocale(org.jakub.backendapi.entities.Enums.ContentLocale.en);
        english.recipe().setIngredients(List.of(new RecipeIngredientDto("rice grains", 200, "g")));
        var result = service.aggregate(List.of(polish, english), List.of(), "en");
        assertThat(result.items()).hasSize(1);
        assertThat(result.items().get(0).amount()).isEqualTo(300d);
        verify(names).resolve("ziarno ryżowe", "pl");
        verify(names).resolve("rice grains", "en");
    }

    @Test
    void allocatesFridgeOnceAcrossMealsAndConvertsUnits() {
        var result = service.aggregate(List.of(slot(day, 300, "g", 2), slot(day.plusDays(1), .3, "kg", 2)),
                List.of(stock(400d, Unit.GRAMS, null)), "pl");
        assertThat(result.items()).hasSize(1);
        assertThat(result.items().get(0).amount()).isEqualTo(200d);
        assertThat(result.items().get(0).usedFromFridge()).isEqualTo(400d);
        assertThat(result.items().get(0).slotIds()).hasSize(2);
    }

    @Test
    void excludesExpiredStockAndSkipsMeals() {
        var dinner = slot(day.plusDays(1), 300, "g", 2);
        var skipped = new Slot(UUID.randomUUID(), day, MealType.LUNCH, 2, false, true,
                dinner.recipe(), null, null, null);
        var result = service.aggregate(List.of(dinner, skipped), List.of(stock(400d, Unit.GRAMS, day)), "pl");
        assertThat(result.items().get(0).amount()).isEqualTo(300d);
        assertThat(result.items().get(0).slotIds()).containsExactly(dinner.id());
    }

    @Test
    void unknownStockDoesNotEraseDemandAndIncompatibleUnitsAreNotConverted() {
        var result = service.aggregate(List.of(slot(day, 300, "g", 2)),
                List.of(stock(null, Unit.GRAMS, null), stock(4d, Unit.PIECES, null)), "pl");
        assertThat(result.items().get(0).amount()).isEqualTo(300d);
        assertThat(result.items().get(0).needsReview()).isTrue();
    }

    @Test
    void scalesServingsAndPreservesUnknownRecipeQuantities() {
        var result = service.aggregate(List.of(slot(day, 300, "g", 4), slot(day, 1, "pinch", 2)), List.of(), "pl");
        assertThat(result.items()).hasSize(2);
        assertThat(result.items().get(0).amount()).isEqualTo(600d);
        assertThat(result.items().get(1).amount()).isNull();
        assertThat(result.items().get(1).needsReview()).isTrue();
    }

    @Test
    void consumesEarliestExpiryFirstWithoutMutatingFridge() {
        var later = stock(300d, Unit.GRAMS, day.plusDays(4));
        var earlier = stock(300d, Unit.GRAMS, day);
        var result = service.aggregate(List.of(slot(day, 300, "g", 2), slot(day.plusDays(2), 300, "g", 2)),
                List.of(later, earlier), "pl");
        assertThat(result.items().get(0).amount()).isZero();
        assertThat(earlier.getAmount()).isEqualTo(300d);
        assertThat(later.getAmount()).isEqualTo(300d);
    }

    @Test
    void doesNotTreatCookedAndRawNamesAsTheSameIngredient() {
        var raw = stock(500d, Unit.GRAMS, null);
        raw.setName("ugotowany ryż");
        var result = service.aggregate(List.of(slot(day, 300, "g", 2)), List.of(raw), "pl");
        assertThat(result.items().get(0).amount()).isEqualTo(300d);
    }

    @Test
    void explicitlyUnknownStockCannotCoverDemandEvenWithAnOldAmount() {
        var unknown = stock(1000d, Unit.GRAMS, null);
        unknown.setQuantityAccuracy(QuantityAccuracy.UNKNOWN);
        var result = service.aggregate(List.of(slot(day, 300, "g", 2)), List.of(unknown), "pl");
        assertThat(result.items().get(0).amount()).isEqualTo(300d);
        assertThat(result.items().get(0).needsReview()).isTrue();
    }

    @Test
    void combinesReviewedTranslationsAndAllocatesTheirSharedStockOnlyOnce() {
        var english = slot(day, 8, "g", 2);
        english.recipe().setIngredients(List.of(new RecipeIngredientDto("Salt", 8, "g")));
        var polish = slot(day.plusDays(1), 4, "g", 2);
        polish.recipe().setIngredients(List.of(new RecipeIngredientDto("sól", 4, "g")));
        var salt = stock(5d, Unit.GRAMS, null); salt.setName("sól");
        var result = service.aggregate(List.of(english, polish), List.of(salt), "pl");
        assertThat(result.items()).hasSize(1);
        var row = result.items().get(0);
        assertThat(row.name()).isEqualTo("sól");
        assertThat(row.amount()).isEqualTo(7d);
        assertThat(row.usedFromFridge()).isEqualTo(5d);
        assertThat(row.slotIds()).containsExactly(english.id(), polish.id());
        assertThat(salt.getAmount()).isEqualTo(5d);
    }

    @Test
    void equivalentCatalogEntriesWithDifferentIdsStillProduceOneRequirement() {
        when(names.resolve("Salt", "pl")).thenReturn(new IngredientNormalizationService.Resolution(
                IngredientNormalizationService.Status.EXACT_CANONICAL, new Ingredient(10L, "Salt", List.of()), "Salt", List.of()));
        when(names.resolve("sól", "pl")).thenReturn(new IngredientNormalizationService.Resolution(
                IngredientNormalizationService.Status.EXACT_CANONICAL, new Ingredient(11L, "sól", List.of()), "sól", List.of()));
        var meal = slot(day, 1, "g", 2);
        meal.recipe().setLocale(org.jakub.backendapi.entities.Enums.ContentLocale.pl);
        meal.recipe().setIngredients(List.of(new RecipeIngredientDto("Salt", 2, "g"), new RecipeIngredientDto("sól", 3, "g")));
        var result = service.aggregate(List.of(meal), List.of(), "pl");
        assertThat(result.items()).hasSize(1);
        assertThat(result.items().get(0).amount()).isEqualTo(5d);
    }

    @Test
    void keepsOriginalRequirementKeyForAnUnchangedSingleIngredient() {
        var meal = slot(day, 1, "g", 2);
        meal.recipe().setIngredients(List.of(new RecipeIngredientDto("Salt", 2, "g")));
        var result = service.aggregate(List.of(meal), List.of(), "pl");
        var oldKey = UUID.nameUUIDFromBytes("name:salt|MASS|2.0|false".getBytes(java.nio.charset.StandardCharsets.UTF_8)).toString();
        assertThat(result.items().get(0).key()).isEqualTo(oldKey);
    }

    @Test
    void preservesOilTypesGarlicFormsAndIncompatibleDimensions() {
        var meal = slot(day, 1, "g", 2);
        meal.recipe().setIngredients(List.of(new RecipeIngredientDto("olive oil", 10, "ml"),
                new RecipeIngredientDto("oliwa", 20, "ml"), new RecipeIngredientDto("oil", 10, "ml"),
                new RecipeIngredientDto("oliwa z oliwek", 10, "g"), new RecipeIngredientDto("garlic clove", 2, "pcs"),
                new RecipeIngredientDto("czosnek", 1, "pcs"), new RecipeIngredientDto("dried basil", 2, "g"),
                new RecipeIngredientDto("Fresh basil leaves", 3, "g")));
        var result = service.aggregate(List.of(meal), List.of(), "pl");
        assertThat(result.items()).hasSize(7);
        assertThat(result.items().stream().filter(i -> i.name().equals("oliwa z oliwek") && i.unit().equals("ml")).findFirst().orElseThrow().amount()).isEqualTo(30d);
    }

    @Test
    void ambiguousCatalogNamesNeverMergeOrConsumeMatchingStock() {
        when(names.resolve("Salt", "pl")).thenReturn(new IngredientNormalizationService.Resolution(
                IngredientNormalizationService.Status.AMBIGUOUS, null, "Salt", List.of()));
        var meal = slot(day, 1, "g", 2);
        meal.recipe().setLocale(org.jakub.backendapi.entities.Enums.ContentLocale.pl);
        meal.recipe().setIngredients(List.of(new RecipeIngredientDto("Salt", 2, "g"), new RecipeIngredientDto("Salt", 3, "g")));
        var salt = stock(50d, Unit.GRAMS, null); salt.setName("Salt");
        var result = service.aggregate(List.of(meal), List.of(salt), "pl");
        assertThat(result.items()).hasSize(2).allSatisfy(row -> {
            assertThat(row.needsReview()).isTrue();
            assertThat(row.usedFromFridge()).isZero();
        });
    }

    @Test
    void anUnknownAmountKeepsEquivalentMeasuredRequirementsTogetherForReview() {
        var meal = slot(day, 1, "g", 2);
        meal.recipe().setIngredients(List.of(new RecipeIngredientDto("fresh basil leaves", 0, "g"),
                new RecipeIngredientDto("świeża bazylia", 15, "g")));
        var result = service.aggregate(List.of(meal), List.of(), "pl");
        assertThat(result.items()).hasSize(1);
        assertThat(result.items().get(0).amount()).isNull();
        assertThat(result.items().get(0).needsReview()).isTrue();
    }

    private Slot slot(LocalDate date, double amount, String unit, int servings) {
        var recipe = new RecipeDto(null, "Ryż", List.of(new RecipeIngredientDto("ryż", amount, unit)),
                List.of("Ugotuj"), "", "20 min", 2);
        return new Slot(UUID.randomUUID(), date, MealType.DINNER, servings, false, false, recipe, null, null, null);
    }
    private FridgeIngredient stock(Double amount, Unit unit, LocalDate expiry) {
        var item = new FridgeIngredient(null, "ryż", expiry, amount, unit, null);
        item.setQuantityAccuracy(amount == null ? QuantityAccuracy.UNKNOWN : QuantityAccuracy.EXACT);
        return item;
    }
}
