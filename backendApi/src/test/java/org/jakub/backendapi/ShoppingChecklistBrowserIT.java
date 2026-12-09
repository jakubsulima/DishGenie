package org.jakub.backendapi;

import org.jakub.backendapi.dto.*;
import org.jakub.backendapi.dto.MealPlanDto.*;
import org.jakub.backendapi.entities.*;
import org.jakub.backendapi.entities.Enums.*;
import org.jakub.backendapi.repositories.*;
import org.jakub.backendapi.services.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import tools.jackson.databind.ObjectMapper;
import java.nio.file.Path;
import java.time.*;
import java.util.*;
import java.util.concurrent.TimeUnit;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

@EnabledIfEnvironmentVariable(named="RUN_CHECKLIST_BROWSER",matches="1")
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.DEFINED_PORT,properties={
    "spring.datasource.url=jdbc:h2:mem:checklist-browser", "server.port=18890", "server.servlet.context-path=/api",
    "allowed.origins=http://127.0.0.1:5175", "security.jwt.token.secret-key=checklist-browser-isolated-test-secret-at-least-32",
    "posthog.enabled=false", "spring.jpa.show-sql=false"
})
class ShoppingChecklistBrowserIT {
    @Autowired UserRepository users;
    @Autowired FridgeIngredientRepository fridge;
    @Autowired PasswordEncoder passwords;
    @Autowired WeekCycleService cycle;
    @Autowired MealPlanGenerationService generation;
    @Autowired MealPlanWorkspaceService workspace;
    @Autowired ObjectMapper json;
    @Autowired RecipeRepository recipes;
    @MockitoBean GeminiService gemini;

    @Test void checklistWorksThroughBrowserApiAndDatabase() throws Exception {
        var aiCalls=new java.util.concurrent.atomic.AtomicInteger();
        when(gemini.generateRecipes(any(RecipeGenerationRequestDto.class),any())).thenAnswer(call->{
            aiCalls.incrementAndGet();
            var recipe=new RecipeDto(null,"Ryż z warzywami",List.of(new RecipeIngredientDto("ryż",300,"g")),List.of("Ugotuj ryż."),"Przepis testowy","15 min",2);
            recipe.setNutrition(new RecipeNutritionDto(400d,10d,70d,5d));
            recipe.setLocale(ContentLocale.pl); return json.writeValueAsString(recipe);
        });
        for(int width:List.of(320,390,1440,480)) {
            var owner=new User();owner.setEmail("checklist-browser-"+width+"@example.com");owner.setPassword(passwords.encode("Browser-test-only-123!"));owner.setRole(Role.USER);owner=users.saveAndFlush(owner);
            var stock=new FridgeIngredient(null,"ryż",null,width==480?null:200d,Unit.GRAMS,owner);stock.setQuantityAccuracy(width==480?QuantityAccuracy.UNKNOWN:QuantityAccuracy.EXACT);fridge.saveAndFlush(stock);
            var settings=new Create(UUID.randomUUID(),LocalDate.now(),1,2,Set.of(MealType.LUNCH),Set.of(Store.LIDL),null,"pl",45,
                    PlanningMode.PRACTICAL,BudgetMode.NONE,new ShoppingOptions(null,1,Set.of(),Set.of(),Set.of(),false));
            var plan=cycle.createSimple(owner.getEmail(),settings).view();
            generation.generate(owner.getEmail(),plan.id(),plan.plan().slots().get(0).id(),new Generate(plan.version(),UUID.randomUUID()));
            workspace.current(owner.getEmail());
        }
        var frontend=Path.of(System.getProperty("user.dir")).resolve("../frontend/recipeai").normalize();
        var node=System.getenv().getOrDefault("PLANNER_TEST_NODE","node");
        var builder=new ProcessBuilder(node,"node_modules/@playwright/test/cli.js","test","e2e/shopping-checklist-backend.spec.ts","--reporter=line","--workers=1")
                .directory(frontend.toFile()).inheritIO();
        if(System.getenv("PLANNER_TEST_GREP")!=null) {builder.command().add("--grep");builder.command().add(System.getenv("PLANNER_TEST_GREP"));}
        builder.environment().put("RECIPEAI_CHECKLIST_BACKEND","http://127.0.0.1:18890");
        builder.environment().put("RECIPEAI_DEV_API_PROXY","http://127.0.0.1:18890");
        builder.environment().put("PLAYWRIGHT_PORT","5175");
        if(Path.of(node).getParent()!=null) builder.environment().put("PATH",Path.of(node).getParent()+":"+builder.environment().getOrDefault("PATH",""));
        var process=builder.start();
        try {assertThat(process.waitFor(240,TimeUnit.SECONDS)).isTrue();assertThat(process.exitValue()).isZero();
            assertThat(aiCalls.get()).as("Library transfers and home-stock review must not call AI").isEqualTo(4);
            var libraryOwner=users.findByEmail("checklist-browser-480@example.com").orElseThrow();
            assertThat(fridge.findByUser_Id(libraryOwner.getId()).get(0).getAmount()).isNull();
            assertThat(recipes.countByUser(libraryOwner)).isEqualTo(1);}
        finally {if(process.isAlive())process.destroyForcibly();}
    }
}
