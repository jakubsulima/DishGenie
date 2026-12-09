package org.jakub.backendapi.services;

import org.jakub.backendapi.dto.RecipeIngredientDto;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class ServingScalingServiceTest {
    private final ServingScalingService service = new ServingScalingService();

    @Test
    void scalesAmountsWithoutMutatingTheOriginalList() {
        List<RecipeIngredientDto> original = List.of(new RecipeIngredientDto("rice", 180, "g"));

        List<RecipeIngredientDto> scaled = service.scale(original, 2, 4);

        assertThat(scaled).singleElement().satisfies(item -> assertThat(item.getAmount()).isEqualTo(360));
        assertThat(original).singleElement().satisfies(item -> assertThat(item.getAmount()).isEqualTo(180));
    }
    @Test
    void scalesCountedIngredientsAndReferencesWithoutChangingTimeOrTemperature() {
        var recipe=new org.jakub.backendapi.dto.RecipeDto(null,"Ryż z jajkami",List.of(new RecipeIngredientDto("ryż",400,"g"),new RecipeIngredientDto("jajka",3,"pcs")),
                List.of("Ugotuj 400 g ryżu przez 20 minut w temperaturze 100°C. Dodaj 3 jajka."),"","20 min",4);
        var scaled=service.scaleRecipe(recipe,2);
        assertThat(scaled.getIngredients().get(1).getAmount()).isEqualTo(1.5);
        assertThat(scaled.getInstructions()).containsExactly("Ugotuj 200 g ryżu przez 20 minut w temperaturze 100°C. Dodaj 1.5 jajka.");
        assertThat(recipe.getIngredients().get(1).getAmount()).isEqualTo(3);
    }
}
