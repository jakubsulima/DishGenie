package org.jakub.backendapi.services;

import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;
import static org.assertj.core.api.Assertions.*;

class RecipeConsistencyTest {
    private final ObjectMapper json=new ObjectMapper();
    @Test void detectsUnlistedChickenButDoesNotBlockAWarningAboutSalt() {
        var recipe=json.readTree("""
            {"servings":2,"ingredients":[{"name":"ryż","amount":200,"unit":"g"},{"name":"sól","amount":20,"unit":"g"}],
             "instructions":["Usmaż kurczaka i ugotuj ryż."]}
            """);
        var issues=RecipeConsistency.inspect(recipe,"pl");
        assertThat(issues).anyMatch(i->i.severity().equals("ERROR")&&i.ingredient().equals("kurczak"));
        assertThat(issues).anyMatch(i->i.severity().equals("WARNING")&&i.code().equals("CHECK_AMOUNT"));
    }
    @Test void negatedIngredientsAreNotInstructionsToAddThem() {
        var recipe=json.readTree("""
            {"servings":2,"ingredients":[{"name":"ryż","amount":200,"unit":"g"}],"instructions":["Przygotuj ryż bez kurczaka."]}
            """);
        assertThat(RecipeConsistency.inspect(recipe,"pl")).noneMatch(i->i.severity().equals("ERROR"));
    }
    @Test void mushroomsDoNotImplyAnOvenInstruction() {
        var recipe=json.readTree("""
            {"servings":2,"ingredients":[{"name":"pieczarki","amount":200,"unit":"g"}],"instructions":["Pokrój pieczarki."]}
            """);
        assertThat(RecipeConsistency.inspect(recipe,"pl")).noneMatch(i->i.code().equals("CHECK_TEMPERATURE"));
    }
}
