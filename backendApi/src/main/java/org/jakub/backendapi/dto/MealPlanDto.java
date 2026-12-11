package org.jakub.backendapi.dto;

import jakarta.validation.constraints.*;
import jakarta.validation.Valid;
import java.math.BigDecimal;
import java.time.*;
import java.util.*;

public final class MealPlanDto {
    private MealPlanDto() {}
    public static final int SIMPLE_PLAN_SCHEMA = 5;
    public enum MealType { BREAKFAST, LUNCH, DINNER }
    public enum Store { LIDL, BIEDRONKA }
    public enum Status { DRAFT, ACCEPTED }
    public enum Action { LOCK, UNLOCK, SKIP, RESTORE, SERVINGS }
    public enum BudgetMode { NONE, SOFT }
    public enum PlanningMode { PRACTICAL, DEALS, PROMOTIONS_FIRST }
    public enum GenerationStatus { RUNNING, COMPLETED, FAILED }

    public record Create(
            @NotNull UUID requestId,
            @NotNull LocalDate startDate,
            @Min(1) @Max(7) int dayCount,
            @Min(1) @Max(100) int servings,
            @NotEmpty @Size(max = 3) Set<@NotNull MealType> mealTypes,
            @NotEmpty @Size(max = 2) Set<@NotNull Store> stores,
            @DecimalMin("0.01") @DecimalMax("100000.00") @Digits(integer = 6, fraction = 2) BigDecimal budget,
            @NotNull @Pattern(regexp = "pl|en") String locale,
            @Min(5) @Max(240) int maxMinutes,
            PlanningMode planningMode, BudgetMode budgetMode, @Valid ShoppingOptions shopping,
            @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_EMPTY)
            @Size(max = 21) List<@NotNull @Valid SavedMeal> savedMeals) {
        public Create {
            planningMode = planningMode == null ? PlanningMode.DEALS : planningMode;
            budgetMode = budgetMode == null ? (budget == null ? BudgetMode.NONE : BudgetMode.SOFT) : budgetMode;
            // Old clients selected both stores to compare the combined basket.
            shopping = shopping == null ? new ShoppingOptions(null, 2, Set.of(), Set.of(), Set.of(), true) : shopping;
            savedMeals = savedMeals == null ? List.of() : List.copyOf(savedMeals);
        }
        public Create(UUID requestId, LocalDate startDate, int dayCount, int servings, Set<MealType> mealTypes,
                      Set<Store> stores, BigDecimal budget, String locale, int maxMinutes,
                      PlanningMode planningMode, BudgetMode budgetMode, ShoppingOptions shopping) {
            this(requestId,startDate,dayCount,servings,mealTypes,stores,budget,locale,maxMinutes,planningMode,budgetMode,shopping,List.of());
        }
        public Create(UUID requestId, LocalDate startDate, int dayCount, int servings, Set<MealType> mealTypes,
                      Set<Store> stores, BigDecimal budget, String locale, int maxMinutes) {
            this(requestId, startDate, dayCount, servings, mealTypes, stores, budget, locale, maxMinutes, null, null, null);
        }
        @AssertTrue public boolean isBudgetConsistent() { return (budgetMode == BudgetMode.NONE) == (budget == null); }
    }
    public record SavedMeal(@NotNull LocalDate date, @NotNull MealType mealType,
                            @NotNull @Positive Long recipeId, @Min(1) @Max(100) int servings) {}
    public record ShoppingOptions(LocalDate shoppingDate, @Min(1) @Max(2) int maxStores,
            @NotNull @Size(max = 2) Set<@NotNull Store> loyaltyStores,
            @NotNull @Size(max = 100) Set<@NotNull UUID> confirmedCouponOffers,
            @NotNull @Size(max = 30) Set<@NotNull UUID> selectedOffers, boolean allowRepeats) {}
    public record RevisionRequest(@Min(0) long version, @NotNull UUID requestId,
            @NotNull RevisionIntent intent, @Size(max = 1000) String comment, @Valid RecipeDto recipe,
            @Size(max = 200) String ingredient, @Size(max = 200) String replacement,
            UUID offerId, @Min(5) @Max(240) Integer maxMinutes, @Min(1) @Max(100) Integer servings) {
        public RevisionRequest(long version, UUID requestId, RevisionIntent intent, String comment, RecipeDto recipe,
                String ingredient, String replacement, UUID offerId, Integer maxMinutes) {
            this(version, requestId, intent, comment, recipe, ingredient, replacement, offerId, maxMinutes, null);
        }
    }
    public enum RevisionIntent { MANUAL, SUBSTITUTE, DEAL, FASTER, SIMPLIFY, TRANSLATE_PL, SWAP }
    public record ApplyRevision(@Min(0) long version, @NotNull UUID previewId) {}
    public record RevisionPreview(UUID id, long planVersion, UUID slotId, RecipeDto before, RecipeDto after,
                                  Shopping shoppingBefore, Shopping shoppingAfter, Instant expiresAt,
                                  StoreOfferDto.Quote quoteBefore, StoreOfferDto.Quote quoteAfter,
                                  String inventoryFingerprint, List<String> unusedProducts, List<UUID> affectedSlots, Integer servingsBefore, Integer servingsAfter) {
        public RevisionPreview(UUID id, long planVersion, UUID slotId, RecipeDto before, RecipeDto after,
                Shopping shoppingBefore, Shopping shoppingAfter, Instant expiresAt, StoreOfferDto.Quote quoteBefore,
                StoreOfferDto.Quote quoteAfter, String inventoryFingerprint, List<String> unusedProducts, List<UUID> affectedSlots) {
            this(id,planVersion,slotId,before,after,shoppingBefore,shoppingAfter,expiresAt,quoteBefore,quoteAfter,inventoryFingerprint,unusedProducts,affectedSlots,null,null);
        }
        public RevisionPreview withServings(int beforeCount, int afterCount) {
            return new RevisionPreview(id,planVersion,slotId,before,after,shoppingBefore,shoppingAfter,expiresAt,quoteBefore,quoteAfter,inventoryFingerprint,unusedProducts,affectedSlots,beforeCount,afterCount);
        }
        public RevisionPreview(UUID id,long planVersion,UUID slotId,RecipeDto before,RecipeDto after,Shopping shoppingBefore,Shopping shoppingAfter,Instant expiresAt,StoreOfferDto.Quote quoteBefore,StoreOfferDto.Quote quoteAfter) {
            this(id,planVersion,slotId,before,after,shoppingBefore,shoppingAfter,expiresAt,quoteBefore,quoteAfter,null,List.of(),List.of());
        }
    }

    public record SettingsChange(@Min(0) long version, @NotNull @Valid Create settings) {}
    public record Version(@Min(0) long version) {}
    public record Change(@Min(0) long version, @NotNull Action action,
                         @Min(1) @Max(100) Integer servings) {}
    public record Generate(@Min(0) long version, @NotNull UUID requestId) {}
    public record Check(@Min(0) long version, @NotBlank @Size(max = 64) String key, boolean checked) {}

    public record Slot(UUID id, LocalDate date, MealType mealType, int servings,
                       boolean locked, boolean skipped, RecipeDto recipe,
                       UUID generationId, GenerationStatus generationStatus, Instant generationStartedAt) {}
    public record MealUse(UUID slotId, LocalDate date, MealType mealType, String recipeName, Double amount,
                          String unit, List<String> ingredientNames) {}
    public record PackageHint(String productName, Store store, double packageAmount, String unit, int packages,
                              double leftoverAmount, String conditions, LocalDate validTo, String sourceUrl) {}
    public record ShoppingItem(String key, String name, Double amount, String unit,
                               double usedFromFridge, List<UUID> slotIds, boolean needsReview, boolean manual,
                               List<MealUse> meals, PackageHint packageHint) {
        public ShoppingItem {
            meals = meals == null ? List.of() : List.copyOf(meals);
        }
        public ShoppingItem(String key, String name, Double amount, String unit, double usedFromFridge, List<UUID> slotIds, boolean needsReview, boolean manual) {
            this(key,name,amount,unit,usedFromFridge,slotIds,needsReview,manual,List.of(),null);
        }
        public ShoppingItem(String key, String name, Double amount, String unit, double usedFromFridge, List<UUID> slotIds, boolean needsReview) {
            this(key, name, amount, unit, usedFromFridge, slotIds, needsReview, false);
        }
    }
    public record Shopping(Instant calculatedAt, List<ShoppingItem> items, Set<String> checkedKeys,
                           String basketOption, StoreOfferDto.Quote quote, UUID syncRequestId, boolean frozen) {
        public Shopping(Instant calculatedAt, List<ShoppingItem> items, Set<String> checkedKeys, String basketOption, StoreOfferDto.Quote quote, UUID syncRequestId) { this(calculatedAt, items, checkedKeys, basketOption, quote, syncRequestId, false); }
        public Shopping(Instant calculatedAt, List<ShoppingItem> items, Set<String> checkedKeys, String basketOption, StoreOfferDto.Quote quote) { this(calculatedAt, items, checkedKeys, basketOption, quote, null); }
        public Shopping(Instant calculatedAt, List<ShoppingItem> items, Set<String> checkedKeys) { this(calculatedAt, items, checkedKeys, null, null, null); }
    }
    public record SelectBasket(@Min(0) long version, @NotNull @Pattern(regexp = "LIDL|BIEDRONKA|COMBINED") String option,
                               @NotNull @Valid StoreOfferDto.QuoteRequest quote) {}
    public record Document(int schemaVersion, Create settings, Status status, List<Slot> slots, Shopping shopping,
                           WeekCycleDto.Cycle cycle) {
        public Document(int schemaVersion, Create settings, Status status, List<Slot> slots, Shopping shopping) {
            this(schemaVersion, settings, status, slots, shopping, null);
        }
        public Document withSlots(List<Slot> next, Status nextStatus, Shopping nextShopping) {
            return new Document(schemaVersion, settings, nextStatus, next, nextShopping, cycle);
        }
    }
    public record View(UUID id, long version, Instant createdAt, Document plan) {}
    public record Summary(UUID id, long version, LocalDate startDate, int dayCount,
                          Status status, int plannedSlots, int totalSlots, int schemaVersion) {}
    public record GenerationWork(View view, Slot slot, boolean execute) {}
}
