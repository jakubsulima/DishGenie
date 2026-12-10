import { useLocation, useParams, useNavigate } from "react-router-dom";
import {
  apiClient,
  generateRecipe,
  deleteClient,
  cleanAiJsonString,
  type RecipeGenerationOptions,
} from "../lib/hooks";
import { useState, useEffect, useCallback, useRef, useContext } from "react";
import { useFridge } from "../context/fridgeContext.tsx";
import { useUser } from "../context/context";
import FoodLoadingScreen from "../components/FoodLoadingScreen";
import { RecipePageSkeleton } from "../components/Skeleton";
import {
  addShoppingItems,
  generateShoppingListFromRecipe,
  fetchShoppingList,
  syncShoppingList,
  writeShoppingList,
} from "../lib/shoppingList";
import { getMealPlan } from '../lib/mealPlans';
import { addChecklistExtras, getMealPlanWorkspace } from '../lib/shoppingChecklist';
import ErrorAlert from "../components/ErrorAlert";
import { captureEvent } from "../lib/posthog";
import { applySeo } from "../lib/seo";
import { clearPendingRecipeSearch } from "../lib/pendingRecipeIntent";
import { useLanguage } from "../context/languageContext";
import {
  applyFridgeOperation,
  createFridgeOperationId,
  undoFridgeOperation,
} from "../lib/fridgeOperations";
import { buildCookedRecipeFridgeChanges } from "../lib/cookedRecipe";
import FridgeOperationSuccess from "../components/FridgeOperationSuccess";

export type { RecipeView as RecipeData } from '../lib/recipe';
import type { RecipeView as RecipeData, RecipeIngredient as IngredientContent } from '../lib/recipe';
import RecipeReader from '../components/RecipeReader';
import { recipePrimary, recipeSecondary } from '../components/RecipeActions';
import { scaleRecipe } from '../lib/recipe';
import { RecipeDialogContext } from '../components/RecipeDialogContext';
export type RecipeIngredient = IngredientContent<string | number | null>;

const GENERATED_RECIPES_REQUEST_COUNT = 3;
const RECIPE_GENERATION_TIMEOUT_MS = 45000;
const GENERATION_FAILED_MESSAGE =
  "Something went wrong while generating the recipe. Please try again.";
type ApiRecord = Record<string, unknown>;

const asRecord = (value: unknown): ApiRecord | null => {
  if (value && typeof value === "object") {
    return value as ApiRecord;
  }
  return null;
};

const getErrorMessage = (error: unknown, fallback: string) => {
  if (error instanceof Error && error.message.trim() !== "") {
    return error.message;
  }
  return fallback;
};

const getErrorStatus = (error: unknown): number | undefined => {
  if (
    error &&
    typeof error === "object" &&
    "status" in error &&
    typeof (error as { status?: unknown }).status === "number"
  ) {
    return (error as { status: number }).status;
  }
  return undefined;
};

const isAbortError = (error: unknown): boolean => {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
};

const getGenerationFailureReason = (error: unknown): string => {
  if (error instanceof Error) {
    const message = error.message.toLowerCase();
    if (message.includes("timed out")) {
      return "timeout";
    }
    if (message.includes("cancel")) {
      return "cancelled";
    }
  }

  return "generation_failed";
};

const parseNumericValue = (value: string | number | null | undefined) => {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const parsedValue =
    typeof value === "number" ? value : Number.parseFloat(value);
  return Number.isFinite(parsedValue) ? parsedValue : null;
};

const parsePreparationMinutes = (timeToPrepare: string) => {
  const parsedValue = Number.parseFloat(timeToPrepare);
  return Number.isFinite(parsedValue) ? parsedValue : null;
};

const getRecipeOptionHighlights = (
  option: RecipeData,
  options: RecipeData[],
) => {
  const highlights: string[] = [];
  const preparationMinutes = parsePreparationMinutes(option.timeToPrepare);
  const allPreparationTimes = options
    .map((recipe) => parsePreparationMinutes(recipe.timeToPrepare))
    .filter((value): value is number => value !== null);
  const ingredientCounts = options.map((recipe) => recipe.ingredients.length);
  const proteinValue = parseNumericValue(option.nutrition?.protein);
  const allProteinValues = options
    .map((recipe) => parseNumericValue(recipe.nutrition?.protein))
    .filter((value): value is number => value !== null);
  const calorieValue = parseNumericValue(option.nutrition?.calories);
  const allCalorieValues = options
    .map((recipe) => parseNumericValue(recipe.nutrition?.calories))
    .filter((value): value is number => value !== null);

  if (
    preparationMinutes !== null &&
    allPreparationTimes.length > 1 &&
    preparationMinutes === Math.min(...allPreparationTimes)
  ) {
    highlights.push("Fastest option");
  }

  if (
    option.ingredients.length === Math.min(...ingredientCounts) &&
    new Set(ingredientCounts).size > 1
  ) {
    highlights.push("Fewest ingredients");
  }

  if (
    proteinValue !== null &&
    allProteinValues.length > 1 &&
    proteinValue === Math.max(...allProteinValues)
  ) {
    highlights.push("Most protein");
  }

  if (
    calorieValue !== null &&
    allCalorieValues.length > 1 &&
    calorieValue === Math.min(...allCalorieValues)
  ) {
    highlights.push("Lightest plate");
  }

  if (!highlights.length) {
    highlights.push("Balanced pick");
  }

  return highlights.slice(0, 2);
};

const normalizeGeneratedRecipes = (
  raw: unknown,
  fallbackLocale: "en" | "pl" = "en",
): RecipeData[] => {
  const rawRecord = asRecord(raw);
  const rawRecipes = rawRecord?.recipes;
  const candidates: unknown[] = Array.isArray(raw)
    ? raw
    : Array.isArray(rawRecipes)
      ? rawRecipes
      : rawRecord
        ? [rawRecord]
        : [];

  return candidates
    .map((candidateValue, index: number) => {
      const candidateWrapper = asRecord(candidateValue);
      const candidate = asRecord(candidateWrapper?.recipe) ?? candidateWrapper;
      if (!candidate) {
        return null;
      }
      const wrapperCoverage = asRecord(candidateWrapper?.fridgeCoverage);

      const name =
        typeof candidate.name === "string" && candidate.name.trim()
          ? candidate.name.trim()
          : `Recipe ${index + 1}`;

      const ingredients = Array.isArray(candidate.ingredients)
        ? candidate.ingredients
            .map((ingredientValue) => {
              const ingredient = asRecord(ingredientValue);
              if (!ingredient) {
                return null;
              }

              const ingredientName =
                typeof ingredient.name === "string"
                  ? ingredient.name.trim()
                  : "";
              if (!ingredientName) {
                return null;
              }

              return {
                name: ingredientName,
                amount:
                  ingredient.amount === undefined || ingredient.amount === null
                    ? null
                    : ingredient.amount,
                unit:
                  typeof ingredient.unit === "string"
                    ? ingredient.unit.trim()
                    : "",
              } as RecipeIngredient;
            })
            .filter(
              (
                ingredient: RecipeIngredient | null,
              ): ingredient is RecipeIngredient => ingredient !== null,
            )
        : [];

      const instructions = Array.isArray(candidate.instructions)
        ? candidate.instructions
            .map((instruction) =>
              typeof instruction === "string" ? instruction.trim() : "",
            )
            .filter((instruction: string) => instruction.length > 0)
        : [];

      const nutritionData = asRecord(candidate.nutrition);

      if (!ingredients.length || !instructions.length) {
        return null;
      }

      return {
        title: name,
        consistencyIssues: Array.isArray(candidate.consistencyIssues) ? candidate.consistencyIssues : [],
        id:
          typeof candidate.id === "string"
            ? candidate.id
            : typeof candidate.id === "number"
              ? String(candidate.id)
              : undefined,
        name,
        description:
          typeof candidate.description === "string"
            ? candidate.description.trim()
            : undefined,
        ingredients,
        instructions,
        timeToPrepare:
          typeof candidate.timeToPrepare === "string" &&
          candidate.timeToPrepare.trim()
            ? candidate.timeToPrepare.trim()
            : "",
        servings:
          typeof candidate.servings === "number" && candidate.servings > 0
            ? candidate.servings
            : 2,
        locale:
          candidate.locale === "pl" || candidate.locale === "en"
            ? candidate.locale
            : fallbackLocale,
        visibility:
          candidate.visibility === "PRIVATE" || candidate.visibility === "PUBLIC"
            ? candidate.visibility
            : undefined,
        canManage: candidate.canManage === true,
        updatedAt: typeof candidate.updatedAt === "string" ? candidate.updatedAt : undefined,
        fridgeCoverage: (() => {
          const coverage = wrapperCoverage ?? asRecord(candidate.fridgeCoverage);
          if (!coverage) {
            return undefined;
          }
          const available = Array.isArray(coverage.available)
            ? coverage.available.filter((value): value is string => typeof value === "string")
            : [];
          const missing = Array.isArray(coverage.missing)
            ? coverage.missing
                .map((value) => {
                  const item = asRecord(value);
                  if (!item || typeof item.name !== "string") {
                    return null;
                  }
                  return {
                    name: item.name,
                    amount:
                      typeof item.amount === "number" || typeof item.amount === "string"
                        ? item.amount
                        : null,
                    unit: typeof item.unit === "string" ? item.unit : "",
                  };
                })
                .filter((value): value is RecipeIngredient => value !== null)
            : [];
          const unresolved = Array.isArray(coverage.unresolved)
            ? coverage.unresolved
                .map((value) => {
                  const item = asRecord(value);
                  if (!item || typeof item.name !== "string") return null;
                  return {
                    name: item.name,
                    amount: typeof item.amount === "number" || typeof item.amount === "string" ? item.amount : null,
                    unit: typeof item.unit === "string" ? item.unit : "",
                  };
                })
                .filter((value): value is RecipeIngredient => value !== null)
            : [];
          return {
            available,
            missing,
            unresolved,
            coverageRatio: typeof coverage.coverageRatio === "number" ? coverage.coverageRatio : undefined,
            reasonCodes: Array.isArray(coverage.reasonCodes)
              ? coverage.reasonCodes.filter((value): value is string => typeof value === "string")
              : undefined,
            explanation:
              typeof coverage.explanation === "string"
                ? coverage.explanation
                : undefined,
          };
        })(),
        nutrition: nutritionData
          ? {
              calories:
                typeof nutritionData.calories === "string" ||
                typeof nutritionData.calories === "number"
                  ? nutritionData.calories
                  : undefined,
              protein:
                typeof nutritionData.protein === "string" ||
                typeof nutritionData.protein === "number"
                  ? nutritionData.protein
                  : undefined,
              carbs:
                typeof nutritionData.carbs === "string" ||
                typeof nutritionData.carbs === "number"
                  ? nutritionData.carbs
                  : undefined,
              fats:
                typeof nutritionData.fats === "string" ||
                typeof nutritionData.fats === "number"
                  ? nutritionData.fats
                  : undefined,
            }
          : undefined,
      } as RecipeData;
    })
    .filter(
      (recipe: RecipeData | null): recipe is RecipeData => recipe !== null,
    );
};

const parseGeneratedRecipeResponse = (
  response: unknown,
  fallbackLocale: "en" | "pl",
): RecipeData[] => {
  try {
    const jsonString = cleanAiJsonString(response);
    const parsedData = JSON.parse(jsonString);
    const generatedRecipes = normalizeGeneratedRecipes(
      parsedData,
      fallbackLocale,
    );

    if (!generatedRecipes.length) {
      throw new Error();
    }

    return generatedRecipes;
  } catch {
    throw new Error(GENERATION_FAILED_MESSAGE);
  }
};

export interface PlannerRecipeView {
  /** Always use the plan snapshot; a catalog recipe may have changed or been deleted. */
  recipe: RecipeData;
  portions: number;
}

const RecipePage = ({ planner }: { planner?: PlannerRecipeView } = {}) => {
  const embedded = useContext(RecipeDialogContext);
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams();
  const recipeId = planner ? undefined : params.id;
  const {
    fridgeItems,
    getFridgeItemNames,
    refreshFridgeItems,
    loading: fridgeLoading,
  } = useFridge();
  const { user } = useUser();
  const { t, locale } = useLanguage();

  const routeState = location.state && typeof location.state === "object"
    ? (location.state as { search?: string; existingRecipe?: RecipeData; generationOptions?: RecipeGenerationOptions })
    : {};
  const { search, generationOptions } = planner ? {} : routeState;
  const existingRecipe = planner?.recipe ?? routeState.existingRecipe;
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [recipeData, setRecipeData] = useState<RecipeData | null>(null);
  const [recipeOptions, setRecipeOptions] = useState<RecipeData[]>([]);
  const [selectedRecipeIndex, setSelectedRecipeIndex] = useState(0);
  const [error, setError] = useState<string>("");
  const [generationRetryKey, setGenerationRetryKey] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isGeneratingShoppingList, setIsGeneratingShoppingList] =
    useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [saveStatus, setSaveStatus] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [targetServings, setTargetServings] = useState<number | null>(null);
  const [isUpdatingCookedFridge, setIsUpdatingCookedFridge] = useState(false);
  const [isUndoingCookedFridge, setIsUndoingCookedFridge] = useState(false);
  const [cookedOperationId, setCookedOperationId] = useState<string | null>(null);
  const [cookedNotice, setCookedNotice] = useState("");

  const currentRecipeIdentifierRef = useRef<string | null>(null);
  const loadedSnapshot = useRef<{ recipe: RecipeData; portions?: number; locale: string } | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const applyGeneratedRecipeResponse = useCallback(
    (response: unknown, identifier: string) => {
      const generatedRecipes = parseGeneratedRecipeResponse(
        response,
        generationOptions?.locale ?? locale,
      );

      setRecipeOptions(generatedRecipes);
      setSelectedRecipeIndex(0);
      setRecipeData(generatedRecipes[0]);
      setTargetServings(generatedRecipes[0].servings ?? 2);
      setSaveStatus("idle");
      currentRecipeIdentifierRef.current = identifier;
    },
    [generationOptions?.locale, locale],
  );

  const resolveGenerationErrorMessage = (error: unknown) => {
    if (!(error instanceof Error) || !error.message) {
      return "Failed to load recipe. Please try again.";
    }

    const normalizedMessage = error.message
      .replace(/^AI Generation Error:\s*/i, "")
      .trim();
    if (!normalizedMessage) {
      return GENERATION_FAILED_MESSAGE;
    }

    if (
      normalizedMessage.startsWith("Server error (502)") ||
      normalizedMessage.includes("502")
    ) {
      return GENERATION_FAILED_MESSAGE;
    }

    return normalizedMessage;
  };

  useEffect(() => {
    if (planner) return;
    const isPublicRecipeDetail = Boolean(recipeId);
    const seoTitle = isLoading
      ? locale === "pl" ? "Wczytywanie przepisu | Dish Genie" : "Loading recipe | Dish Genie"
      : recipeData?.name
        ? `${recipeData.name} | Dish Genie`
        : isPublicRecipeDetail
          ? locale === "pl" ? "Szczegóły przepisu | Dish Genie" : "Recipe details | Dish Genie"
          : locale === "pl" ? "Generator przepisów | Dish Genie" : "Recipe generator | Dish Genie";
    const seoDescription = recipeData?.description?.trim()
      ? recipeData.description.trim()
      : isPublicRecipeDetail
        ? locale === "pl"
          ? "Otwórz publiczny przepis Dish Genie i zobacz składniki, instrukcje oraz czas przygotowania."
          : "Open a public recipe on Dish Genie to view ingredients, steps, and cooking time."
        : locale === "pl"
          ? "Wygeneruj przepis ze swoich składników, zapisz go lub wypróbuj inną propozycję."
          : "Generate a recipe from your ingredients, then save it or try a different variation.";

    applySeo({
      title: seoTitle,
      description: seoDescription,
      canonicalPath: location.pathname,
      noindex: !isPublicRecipeDetail,
    });
  }, [isLoading, locale, location.pathname, recipeData, recipeId, planner]);

  useEffect(() => {
    if (recipeData && targetServings === null) {
      setTargetServings(recipeData.servings ?? 2);
    }
  }, [recipeData, targetServings]);

  useEffect(() => {
    const loadRecipe = async () => {
      if (existingRecipe) {
        // Fridge refreshes must not reload an unchanged snapshot or reset its view.
        if (loadedSnapshot.current?.recipe === existingRecipe
          && loadedSnapshot.current.portions === planner?.portions
          && loadedSnapshot.current.locale === locale) return;
        loadedSnapshot.current = { recipe: existingRecipe, portions: planner?.portions, locale };
        const localizedExistingRecipe = {
          ...existingRecipe,
          locale: existingRecipe.locale ?? locale,
        };
        setRecipeOptions([]);
        setSelectedRecipeIndex(0);
        setSaveStatus("idle");
        setRecipeData(localizedExistingRecipe);
        setTargetServings(planner?.portions ?? localizedExistingRecipe.servings ?? 2);
        setIsLoading(false);
        setError("");
        return;
      }

      loadedSnapshot.current = null;

      if (recipeId) {
        if (currentRecipeIdentifierRef.current !== recipeId) {
          try {
            setIsLoading(true);
            setError("");
            const response = await apiClient(`getRecipe/${recipeId}`, false);
            const normalizedRecipe = normalizeGeneratedRecipes(
              response,
              locale,
            )[0];
            if (!normalizedRecipe) {
              throw new Error("Failed to load recipe.");
            }
            setRecipeOptions([]);
            setSelectedRecipeIndex(0);
            setSaveStatus("idle");
            setRecipeData(normalizedRecipe);
            setTargetServings(normalizedRecipe.servings ?? 2);
            currentRecipeIdentifierRef.current = recipeId;
          } catch (err: unknown) {
            console.error("Error fetching recipe:", err);
            setError("Failed to load recipe. Please try again.");
            currentRecipeIdentifierRef.current = null;
          } finally {
            setIsLoading(false);
          }
        } else {
          setIsLoading(false);
        }
        return;
      }

      if (search) {
        clearPendingRecipeSearch();
        if (!fridgeLoading) {
          if (currentRecipeIdentifierRef.current !== search) {
            try {
              setIsLoading(true);
              setError("");
              const fridgeIngredients = getFridgeItemNames() as string[] & {
                __structuredItems?: typeof fridgeItems;
              };
              Object.defineProperty(fridgeIngredients, "__structuredItems", {
                value: fridgeItems,
                enumerable: false,
              });
              captureEvent("recipe_generation_requested", {
                requestRecipeCount: GENERATED_RECIPES_REQUEST_COUNT,
                fridgeItemCount: fridgeIngredients.length,
                isAuthenticated: Boolean(user),
              });
              abortControllerRef.current?.abort();
              const controller = new AbortController();
              abortControllerRef.current = controller;
              let timedOut = false;
              const timeoutId = window.setTimeout(() => {
                timedOut = true;
                controller.abort();
              }, RECIPE_GENERATION_TIMEOUT_MS);

              let response: unknown;
              try {
                response = generationOptions
                  ? await generateRecipe(
                      search,
                      fridgeIngredients,
                      controller.signal,
                      GENERATED_RECIPES_REQUEST_COUNT,
                      { structured: true, generationOptions },
                    )
                  : await generateRecipe(
                      search,
                      fridgeIngredients,
                      controller.signal,
                      GENERATED_RECIPES_REQUEST_COUNT,
                    );
              } catch (generationError: unknown) {
                if (isAbortError(generationError) && timedOut) {
                  throw new Error(
                    `Recipe generation timed out after ${Math.floor(RECIPE_GENERATION_TIMEOUT_MS / 1000)} seconds. Please retry.`,
                  );
                }
                throw generationError;
              } finally {
                window.clearTimeout(timeoutId);
              }

              applyGeneratedRecipeResponse(response, search);
              const generatedRecipes = parseGeneratedRecipeResponse(
                response,
                generationOptions?.locale ?? locale,
              );
              captureEvent("recipe_generation_succeeded", {
                generatedRecipeCount: generatedRecipes.length,
                fridgeItemCount: fridgeIngredients.length,
              });
              setIsLoading(false);
            } catch (err: unknown) {
              if (isAbortError(err)) return; // new request owns loading state
              console.error("Error generating recipe:", err);
              captureEvent("recipe_generation_failed", {
                reason: getGenerationFailureReason(err),
              });
              setError(resolveGenerationErrorMessage(err));
              setRecipeOptions([]);
              currentRecipeIdentifierRef.current = null;
              setIsLoading(false);
            }
          } else {
            setIsLoading(false);
          }
        }
        return;
      }

      if (!fridgeLoading) {
        setError("No search term or recipe ID provided");
        setIsLoading(false);
        setRecipeData(null);
        setRecipeOptions([]);
        currentRecipeIdentifierRef.current = null;
      }
    };

    loadRecipe();
  }, [
    search,
    fridgeLoading,
    existingRecipe,
    planner?.portions,
    recipeId,
    applyGeneratedRecipeResponse,
    fridgeItems,
    getFridgeItemNames,
    generationRetryKey,
    user,
    generationOptions,
    locale,
  ]);

  const handleRetryGeneration = () => {
    currentRecipeIdentifierRef.current = null;
    setError("");
    setRecipeData(null);
    setRecipeOptions([]);
    setIsLoading(true);
    setGenerationRetryKey((previous) => previous + 1);
  };

  const handleSelectRecipe = (index: number) => {
    if (index < 0 || index >= recipeOptions.length) {
      return;
    }

    setSelectedRecipeIndex(index);
    setRecipeData(recipeOptions[index]);
    setTargetServings(recipeOptions[index].servings ?? 2);
    setSaveStatus("idle");
    setError("");
  };

  const saveRecipe = async () => {
    if (
      !recipeData?.name ||
      !recipeData?.ingredients?.length ||
      !recipeData?.instructions?.length
    ) {
      setError("Recipe data is incomplete and cannot be saved.");
      return;
    }
    try {
      setSaveStatus("saving");
      setError("");
      const selected = scaleRecipe(recipeData, targetServings ?? recipeData.servings ?? 2);
      await apiClient("addRecipe", true, {
        name: recipeData.name,
        description: recipeData.description,
        timeToPrepare: recipeData.timeToPrepare,
        ingredients: selected.ingredients,
        instructions: selected.instructions,
        nutrition: recipeData.nutrition,
        servings: selected.servings ?? 2,
        locale: recipeData.locale ?? generationOptions?.locale ?? locale,
      });
      captureEvent("recipe_saved", {
        ingredientCount: recipeData.ingredients.length,
        instructionCount: recipeData.instructions.length,
      });
      setSaveStatus("saved");
    } catch (error: unknown) {
      setSaveStatus("error");
      const status = getErrorStatus(error);
      if (status === 401) {
        setError("You must be logged in to save a recipe.");
      } else if (status === 409) {
        setError("This recipe is already saved in your collection.");
      } else if (status === 403) {
        setError(
          "You reached your current recipe limit. Remove one saved recipe or switch to a paid plan.",
        );
      } else {
        setError(
          getErrorMessage(error, "Failed to save recipe. Please try again."),
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleGenerateShoppingList = async () => {
    if (!recipeData?.ingredients?.length) {
      setError("No ingredients available to generate shopping list.");
      return;
    }

    if (isGeneratingShoppingList) {
      return;
    }

    if (!user?.id) {
      navigate("/login", {
        state: {
          from: {
            pathname: location.pathname,
            search: location.search,
            state: location.state ?? null,
          },
        },
      });
      return;
    }

    setError("");

    const baseServings = recipeData.servings ?? 2;
    const selectedServings = targetServings ?? baseServings;
    const recipeIngredientsPayload = recipeData.ingredients.map((ingredient) => ({
      name: ingredient.name,
      amount:
        typeof ingredient.amount === "number"
          ? Number((ingredient.amount * selectedServings / baseServings).toFixed(4))
          : ingredient.amount,
      unit: ingredient.unit,
    }));

    try {
      setIsGeneratingShoppingList(true);
      const sourceIngredients = recipeId
        ? await generateShoppingListFromRecipe(recipeIngredientsPayload, {
            recipeId,
            targetServings: selectedServings,
            excludeStaples: false,
          })
        : await generateShoppingListFromRecipe(recipeIngredientsPayload);

      const workspace = await getMealPlanWorkspace();
      const activePlan = workspace.activePlanId ? await getMealPlan(workspace.activePlanId) : null;
      const extras = sourceIngredients.map((ingredient) => ({
          name: ingredient.name,
          amount: ingredient.amount == null ? null : Number(ingredient.amount),
          unit: ingredient.unit ?? null,
        }));
      if (activePlan?.plan.shopping?.frozen) {
        await addChecklistExtras(activePlan, extras, `${user.id}:${recipeId ?? recipeData.name}:${selectedServings}`);
      } else {
        writeShoppingList(await fetchShoppingList());
        await syncShoppingList(addShoppingItems(extras));
      }
      captureEvent("shopping_list_generated", {
        addedItemCount: sourceIngredients.length,
      });

      navigate(activePlan?.plan.shopping?.frozen ? `/ShoppingList?plan=${encodeURIComponent(activePlan.id)}` : "/ShoppingList?manual=1");
    } catch (error: unknown) {
      setError(
        getErrorMessage(
          error,
          "Failed to generate shopping list. Please try again.",
        ),
      );
    } finally {
      setIsGeneratingShoppingList(false);
    }
  };

  const shoppingListButtonLabel = isGeneratingShoppingList
    ? "Generating Shopping List"
    : user
      ? "Generate Shopping List"
      : "Log In to Generate Shopping List";

  const displayedIngredients = recipeData ? scaleRecipe(recipeData, planner?.portions ?? targetServings ?? recipeData.servings ?? 2).ingredients : [];

  const handleCooked = async () => {
    if (!user?.id || isUpdatingCookedFridge || cookedOperationId) {
      return;
    }

    const changes = buildCookedRecipeFridgeChanges(
      displayedIngredients,
      fridgeItems,
    );
    if (changes.length === 0) {
      setCookedNotice("No matching ingredients found in the fridge.");
      return;
    }

    const operationId = createFridgeOperationId();
    setIsUpdatingCookedFridge(true);
    setCookedNotice("");
    setError("");
    try {
      await applyFridgeOperation({
        operationId,
        source: "COOKED_RECIPE",
        sourceReference: (recipeId ?? `recipe:${recipeData?.name ?? "generated"}`).slice(0, 100),
        changes,
      });
      await refreshFridgeItems();
      setCookedOperationId(operationId);
    } catch (cookedError: unknown) {
      setError(
        getErrorMessage(
          cookedError,
          "Could not update the fridge after cooking.",
        ),
      );
    } finally {
      setIsUpdatingCookedFridge(false);
    }
  };

  const undoCookedFridgeUpdate = async () => {
    if (!cookedOperationId || isUndoingCookedFridge) {
      return;
    }

    setIsUndoingCookedFridge(true);
    setError("");
    try {
      await undoFridgeOperation(
        cookedOperationId,
        createFridgeOperationId(),
      );
      await refreshFridgeItems();
      setCookedOperationId(null);
      setCookedNotice("Fridge update undone.");
    } catch (undoError: unknown) {
      setError(
        getErrorMessage(undoError, "Could not undo the fridge update."),
      );
    } finally {
      setIsUndoingCookedFridge(false);
    }
  };

  const handleDelete = async () => {
    if (!recipeId) return;

    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }

    try {
      setIsLoading(true);
      await deleteClient(`deleteRecipe/${recipeId}`);
      navigate("/Recipes");
    } catch (err: unknown) {
      console.error("Error deleting recipe:", err);
      setError(getErrorMessage(err, "Failed to delete recipe."));
    } finally {
      setIsLoading(false);
      setConfirmDelete(false);
    }
  };

  const handleTogglePublication = async () => {
    if (
      !recipeId ||
      !user ||
      !recipeData?.canManage ||
      !recipeData.visibility ||
      isPublishing
    ) {
      return;
    }

    const nextVisibility = recipeData.visibility === "PUBLIC" ? "PRIVATE" : "PUBLIC";
    if (nextVisibility === "PUBLIC" && !confirmPublish) {
      setConfirmPublish(true);
      return;
    }

    try {
      setIsPublishing(true);
      setError("");
      await apiClient(
        `${nextVisibility === "PUBLIC" ? "publishRecipe" : "unpublishRecipe"}/${recipeId}`,
        true,
        null,
      );
      setRecipeData((current) =>
        current ? { ...current, visibility: nextVisibility } : current,
      );
    } catch (publicationError: unknown) {
      setError(
        getErrorMessage(
          publicationError,
          "Could not update recipe visibility. Please try again.",
        ),
      );
    } finally {
      setIsPublishing(false);
      setConfirmPublish(false);
    }
  };

  useEffect(() => {
    if (!confirmPublish) {
      return;
    }

    const timeoutId = window.setTimeout(() => setConfirmPublish(false), 5000);
    return () => window.clearTimeout(timeoutId);
  }, [confirmPublish]);

  useEffect(() => {
    if (!confirmDelete) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      setConfirmDelete(false);
    }, 5000);

    return () => window.clearTimeout(timeoutId);
  }, [confirmDelete]);

  if (isLoading) {
    const isGeneratingRecipe = Boolean(search) && !recipeId && !existingRecipe;

    if (isGeneratingRecipe) {
      return (
        <FoodLoadingScreen
          title={t("Generating your recipe...")}
          subtitle={t(
            "Mixing ingredients, matching flavors, and adding a spicy twist",
          )}
          variant="generating"
        />
      );
    }

    return <RecipePageSkeleton />;
  }

  if (!recipeData) {
    const canRetryGeneration = Boolean(search) && !recipeId && !existingRecipe;

    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4">
        <div className="rounded-2xl border border-primary/15 bg-secondary px-6 py-8 text-center shadow-sm">
          <div className="text-xl font-semibold text-text">
            {t("No recipe data available")}
          </div>
          <p className="mt-1 text-sm text-text/60">
            {error ? t(error) : t("Try generating a new recipe from the homepage.")}
          </p>

          {canRetryGeneration && (
            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={handleRetryGeneration}
                className="rounded-lg bg-accent px-4 py-2.5 font-semibold text-text transition-colors hover:bg-accent/90"
              >
                {t("Retry Generation")}
              </button>
              <button
                type="button"
                onClick={() => navigate("/")}
                className="rounded-lg border border-primary/20 bg-background px-4 py-2.5 font-semibold text-text transition-colors hover:border-accent/50"
              >
                {t("Back to Home")}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const savedPrimary = !planner && !recipeId && user
    ? <button type="button" className={recipePrimary} onClick={() => void saveRecipe()} disabled={saveStatus === 'saving' || saveStatus === 'saved'}>
      {t(saveStatus === 'saving' ? 'Saving...' : saveStatus === 'saved' ? 'Saved ✓' : 'Save Recipe')}
    </button> : undefined;
  return <div className={planner || embedded ? 'planner-recipe bg-background' : 'mobile-page-enter min-h-screen bg-background'}>
    <div className={planner || embedded ? 'mx-auto max-w-5xl' : 'mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8'}>
      <ErrorAlert message={error ? t(error) : ''} className="mb-5" onAutoHide={() => setError('')} />
      <RecipeReader key={recipeId ?? `${selectedRecipeIndex}:${recipeData.name}`} recipe={recipeData}
        initialServings={planner?.portions ?? recipeData.servings} previewOnly={Boolean(planner)} guardNavigation={!planner}
        onServingsChange={setTargetServings}
        onReload={recipeId ? async () => {
          const response = await apiClient(`getRecipe/${recipeId}`, false);
          const latest = normalizeGeneratedRecipes(response, locale)[0];
          if (!latest) throw new Error(t('Failed to load recipe.'));
          setRecipeData(latest);
        } : undefined}
        onSave={recipeId && user && recipeData.canManage && !planner ? async draft => {
          const response = await apiClient(`updateRecipe/${recipeData.id ?? recipeId}`, true, { ...draft, updatedAt: recipeData.updatedAt });
          const updated = normalizeGeneratedRecipes(response, locale)[0];
          if (!updated) throw new Error(t('Failed to load recipe.'));
          const saved = { ...updated, canManage: true };
          setRecipeData(saved); setTargetServings(saved.servings ?? null);
          return saved;
        } : undefined}
        primary={savedPrimary}
        beforeContent={<>
        {!recipeId && recipeOptions.length > 1 && (
          <section className="mobile-card-enter mobile-card-delay-1 mt-6 rounded-2xl border border-primary/10 bg-secondary p-5">
            <h3 className="text-lg font-semibold text-text">
              {t("Choose One Of {count} Different Recipes", {
                count: recipeOptions.length,
              })}
            </h3>
            <p className="mt-1 text-sm text-text/60">
              {t(
                "Generated in one request with intentionally different cuisine, technique, and core ingredients.",
              )}
            </p>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {recipeOptions.map((option, index) => {
                const highlights = getRecipeOptionHighlights(
                  option,
                  recipeOptions,
                );

                return (
                  <button
                    key={`${option.name}-${index}`}
                    onClick={() => handleSelectRecipe(index)}
                    className={`rounded-xl border px-3 py-3 text-left transition-colors ${
                      selectedRecipeIndex === index
                        ? "border-accent bg-accent/15"
                        : "border-primary/15 bg-background hover:border-accent/45"
                    }`}
                  >
                    <p className="text-xs font-semibold uppercase tracking-wide text-text/60">
                      {t("Option {number}", { number: index + 1 })}
                    </p>
                    <p className="mt-1 line-clamp-2 font-semibold text-text">
                      {option.name}
                    </p>
                    {highlights.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {highlights.map((highlight) => (
                          <span
                            key={highlight}
                            className="rounded-full border border-accent/35 bg-accent/10 px-2 py-1 text-[11px] font-semibold leading-tight text-text/70"
                          >
                            {t(highlight)}
                          </span>
                        ))}
                      </div>
                    )}
                    {option.description && (
                      <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-text/60">
                        {option.description}
                      </p>
                    )}
                    <p className="mt-2 text-xs text-text/60">
                      {t("{count} ingredients", {
                        count: option.ingredients.length,
                      })}
                      {option.timeToPrepare ? ` • ${option.timeToPrepare}` : ""}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>
        )}


          {cookedOperationId && <FridgeOperationSuccess message={isUndoingCookedFridge ? 'Undoing fridge update...' : 'Fridge updated after cooking.'} onUndo={isUndoingCookedFridge ? undefined : undoCookedFridgeUpdate} />}
          {cookedNotice && <p role="status" className="mb-3 text-sm">{t(cookedNotice)}</p>}
        </>}
        actions={!planner ? <>
          {user && <button type="button" className={recipeSecondary} onClick={() => void handleCooked()} disabled={fridgeLoading || isUpdatingCookedFridge || Boolean(cookedOperationId)}>{t(isUpdatingCookedFridge ? 'Updating fridge...' : cookedOperationId ? 'Cooked ✓' : 'Cooked')}</button>}
          <button type="button" className={recipeSecondary} disabled={isGeneratingShoppingList} onClick={() => void handleGenerateShoppingList()}>{t(shoppingListButtonLabel)}</button>
          {recipeId && user && recipeData.canManage && <>
            {recipeData.visibility && <button type="button" className={recipeSecondary} disabled={isPublishing} onClick={() => void handleTogglePublication()}>{t(isPublishing ? 'Saving...' : confirmPublish ? 'Confirm Publish' : recipeData.visibility === 'PUBLIC' ? 'Unpublish Recipe' : 'Publish Recipe')}</button>}
            {confirmPublish && <p className="px-3 text-xs">{t('Confirming will make this recipe visible to everyone.')}</p>}
            <button type="button" className={recipeSecondary} onClick={() => void handleDelete()}>{t(confirmDelete ? 'Click Again to Confirm Delete' : 'Delete Recipe')}</button>
          </>}
        </> : undefined}>
        {recipeData.fridgeCoverage && <details className="mb-5 rounded-xl border border-primary/10 px-3"><summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold">{t('Ingredients from your fridge')}</summary>
        {recipeData.fridgeCoverage && (
          <section className="mobile-card-enter mobile-card-delay-1 mt-6 overflow-hidden rounded-3xl border border-primary/10 bg-gradient-to-br from-secondary via-secondary to-accent/10 shadow-sm">
            <div className="flex items-start justify-between gap-4 border-b border-primary/10 px-5 py-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-text/50">
                  {t("Fridge match")}
                </p>
                <h2 className="mt-1 text-lg font-bold text-text">
                  {t("Ready from your fridge: {count}", {
                    count: recipeData.fridgeCoverage.available?.length ?? 0,
                  })}
                </h2>
              </div>
              {typeof recipeData.fridgeCoverage.coverageRatio === "number" && (
                <span className="shrink-0 rounded-full border border-accent/30 bg-accent/15 px-3 py-1.5 text-xs font-bold text-text">
                  {t("{percent}% covered", {
                    percent: Math.round(recipeData.fridgeCoverage.coverageRatio * 100),
                  })}
                </span>
              )}
            </div>

            <div className="grid gap-3 p-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-accent/25 bg-background/80 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-text/55">
                  {t("Already on hand")}
                </h3>
                {recipeData.fridgeCoverage.available?.length ? (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {recipeData.fridgeCoverage.available.map((ingredient) => (
                      <li
                        key={ingredient}
                        className="rounded-full bg-accent/20 px-3 py-1.5 text-sm font-semibold text-text"
                      >
                        ✓ {ingredient}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-text/60">
                    {t("No confident matches yet")}
                  </p>
                )}
              </div>

              <div className="rounded-2xl border border-primary/10 bg-background/65 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-text/55">
                  {t("Still needed")}
                </h3>
                {recipeData.fridgeCoverage.missing?.length ? (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {recipeData.fridgeCoverage.missing.map((ingredient) => (
                      <li
                        key={`${ingredient.name}-${ingredient.amount}-${ingredient.unit}`}
                        className="rounded-full border border-primary/10 bg-secondary px-3 py-1.5 text-sm text-text/80"
                      >
                        {ingredient.name}
                        {ingredient.amount != null
                          ? ` · ${ingredient.amount}${ingredient.unit ? ` ${ingredient.unit}` : ""}`
                          : ""}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm font-semibold text-text/70">
                    {t("Nothing else needed")}
                  </p>
                )}
              </div>

              {recipeData.fridgeCoverage.unresolved?.length ? (
                <div className="rounded-2xl border border-primary/10 bg-background/50 p-4 sm:col-span-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-text/55">
                    {t("Amounts to check")}
                  </h3>
                  <p className="mt-2 text-sm text-text/70">
                    {recipeData.fridgeCoverage.unresolved
                      .map((ingredient) => ingredient.name)
                      .join(", ")}
                  </p>
                </div>
              ) : null}
            </div>

            {recipeData.fridgeCoverage.explanation && (
              <div className="mx-4 mb-4 flex gap-3 rounded-2xl bg-text px-4 py-3 text-background">
                <span aria-hidden="true" className="text-accent">✦</span>
                <p className="text-sm leading-relaxed">
                  <span className="font-bold">{t("Recipe note")}:</span>{" "}
                  {recipeData.fridgeCoverage.explanation}
                </p>
              </div>
            )}
          </section>
        )}


        </details>}
      </RecipeReader>
    </div>
  </div>;
};

export default RecipePage;
