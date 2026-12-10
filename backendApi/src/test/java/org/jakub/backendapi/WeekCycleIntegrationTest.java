package org.jakub.backendapi;

import org.jakub.backendapi.dto.*;
import org.jakub.backendapi.exceptions.AppException;
import org.jakub.backendapi.dto.MealPlanDto.*;
import org.jakub.backendapi.dto.WeekCycleDto.*;
import org.jakub.backendapi.entities.*;
import org.jakub.backendapi.entities.Enums.*;
import org.jakub.backendapi.repositories.*;
import org.jakub.backendapi.services.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.ObjectMapper;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties={"security.jwt.token.secret-key=cycle-integration-test-secret-key-32-characters","posthog.enabled=false","spring.jpa.show-sql=false","app.planner.jobs-enabled=false"})
@AutoConfigureMockMvc
@org.springframework.context.annotation.Import(org.jakub.backendapi.OffersEnabledTestConfiguration.class)
class WeekCycleIntegrationTest {
    @Autowired WeekCycleService cycle; @Autowired WeekCycleSupport support; @Autowired PreparedPortionService portions; @Autowired ShoppingTripService trips;
    @Autowired MealPlanRevisionService revisions; @Autowired MealPlanRevisionStore revisionStore;
    @Autowired MealPlanService plans; @Autowired MealPlanGenerationService generation; @Autowired MealPlanJobService jobs;
    @Autowired UserRepository users; @Autowired FridgeIngredientRepository fridge; @Autowired IngredientRepository ingredients;
    @Autowired MealPlanGenerationRepository jobRepository;
    @Autowired ShoppingTripRepository tripRepository;
    @Autowired RecipeService recipes;
    @Autowired MealPlanItemPriceService itemPrices; @Autowired MealPlanPricingService pricing;
    @Autowired ShoppingListItemRepository manual; @Autowired ObjectMapper json; @Autowired MockMvc mvc;
    @MockitoBean GeminiService gemini;
    @Autowired ShoppingChecklistService checklists;
    @Autowired PlannerRecipeService plannerRecipes;
    @Autowired StoreOfferService storeOffers;
    @Autowired RecipeGenerationQuotaService quotas;
    @Autowired MealPlanWorkspaceService workspace;
    @Autowired MealPlanWorkspaceRepository workspaces;
    String email; User owner; AtomicInteger calls;
    @BeforeEach void setup() {
        email="cycle-"+UUID.randomUUID()+"@example.com";owner=new User();owner.setEmail(email);owner.setRole(Role.USER);owner=users.saveAndFlush(owner);
        if(ingredients.findByNameIgnoreCase("ryż").isEmpty()) ingredients.saveAndFlush(new Ingredient(null,"ryż",List.of()));
        calls=new AtomicInteger();when(gemini.generateRecipes(any(RecipeGenerationRequestDto.class),any())).thenAnswer(c->json.writeValueAsString(recipe("Ryż testowy "+calls.incrementAndGet(),300)));
    }
    Create settings(int days) {return new Create(UUID.randomUUID(),LocalDate.now(ZoneId.of("Europe/Warsaw")).plusDays(1),days,2,Set.of(MealType.LUNCH),Set.of(Store.LIDL),null,"pl",45,PlanningMode.PRACTICAL,BudgetMode.NONE,new ShoppingOptions(LocalDate.now(),1,Set.of(),Set.of(),Set.of(),false));}
    RecipeDto recipe(String name,double amount) {var r=new RecipeDto(null,name,List.of(new RecipeIngredientDto("ryż",amount,"g")),List.of("Ugotuj ryż."),"Kontrolowany przepis","10 min",2);r.setLocale(ContentLocale.pl);return r;}
    FridgeIngredient rice(Double amount,QuantityAccuracy accuracy) {var i=new FridgeIngredient(null,"ryż",null,amount,Unit.GRAMS,owner);i.setQuantityAccuracy(accuracy);return fridge.saveAndFlush(i);}
    View generate(View p,int index) {return generation.generate(email,p.id(),p.plan().slots().get(index).id(),new Generate(p.version(),UUID.randomUUID()));}
    View change(View p,BatchChange in) {var preview=cycle.preview(email,p.id(),in);return cycle.apply(email,p.id(),new WeekCycleService.Apply(p.version(),UUID.randomUUID(),preview.id()));}
    BatchChange share(View p,int from,int to) {return new BatchChange(p.version(),UUID.randomUUID(),"SHARE",p.plan().slots().get(from).id(),p.plan().slots().get(to).id(),2,null,true,false,null);}
    double stock(){return fridge.findByUser_Id(owner.getId()).stream().mapToDouble(i->i.getAmount()==null?0:i.getAmount()).sum();}

    @Test void editingLibraryRecipeKeepsPlanSnapshotAndRejectsStaleDraft() {
        var saved=recipes.saveRecipeDto(recipe("Biblioteka "+UUID.randomUUID(),300),email);
        var settings=settings(1);
        var seeded=new Create(settings.requestId(),settings.startDate(),1,2,settings.mealTypes(),settings.stores(),null,"pl",45,
            settings.planningMode(),settings.budgetMode(),settings.shopping(),List.of(new SavedMeal(settings.startDate(),MealType.LUNCH,saved.getId(),2)));
        var plan=cycle.createSimple(email,seeded).view();
        var before=recipes.getRecipeByIdentifier(saved.getId().toString(),email);
        var draft=recipe(before.getName(),600);draft.setServings(4);draft.setUpdatedAt(before.getUpdatedAt());
        var updated=recipes.updateRecipe(saved.getId(),draft,email);
        assertThat(updated.getServings()).isEqualTo(4);
        assertThat(updated.isCanManage()).isTrue();
        assertThat(updated.getUpdatedAt()).isNotNull().isNotEqualTo(before.getUpdatedAt());
        assertThat(plans.get(email,plan.id()).plan().slots().get(0).recipe().getIngredients().get(0).getAmount()).isEqualTo(300);
        assertThatThrownBy(()->recipes.updateRecipe(saved.getId(),draft,email)).isInstanceOf(AppException.class);
        assertThat(recipes.getRecipeByIdentifier(saved.getId().toString(),email).getIngredients().get(0).getAmount()).isEqualTo(600);
        assertThat(calls.get()).isZero();
    }

    @Test void recipeAndServingChangesApplyTogetherToLinkedCooking() {
        var plan=generate(generate(cycle.create(email,new Start(settings(2),List.of(),Set.of())).view(),0),1);
        plan=change(plan,share(plan,0,1));
        var slot=plan.plan().slots().get(0);
        var edited=recipe("Poprawiony ryż",900);edited.setServings(6);
        var preview=cycle.preview(email,plan.id(),new BatchChange(plan.version(),UUID.randomUUID(),"RECIPE",slot.id(),null,4,edited,false,false,null));
        assertThat(plans.get(email,plan.id()).plan().slots().get(0).servings()).isEqualTo(2);
        var applied=cycle.apply(email,plan.id(),new WeekCycleService.Apply(plan.version(),UUID.randomUUID(),preview.id()));
        assertThat(applied.plan().slots().get(0).servings()).isEqualTo(4);
        assertThat(applied.plan().slots().get(1).servings()).isEqualTo(2);
        assertThat(cycle.cookingPreview(email,applied.id(),applied.plan().cycle().batches().get(0).id(),null).portions()).isEqualTo(6);
        assertThat(cycle.previewShopping(email,applied.id()).items().get(0).amount()).isEqualTo(900);
        var retained=change(applied,new BatchChange(applied.version(),UUID.randomUUID(),"SKIP",applied.plan().slots().get(1).id(),null,null,null,false,true,null));
        var larger=recipe("Ryż z zachowanym zapasem",1200);larger.setServings(8);
        var withExtra=change(retained,new BatchChange(retained.version(),UUID.randomUUID(),"RECIPE",slot.id(),null,6,larger,false,false,null));
        assertThat(cycle.cookingPreview(email,withExtra.id(),withExtra.plan().cycle().batches().get(0).id(),null).portions()).isEqualTo(8);
        assertThat(withExtra.plan().slots().get(0).servings()).isEqualTo(6);
    }

    @Test void savedRecipesRoundTripWithoutAiAndKeepIndependentCopies() {
        var original=recipe("Zapisany ryż "+UUID.randomUUID(),400);original.setServings(4);
        original.setNutrition(new RecipeNutritionDto(300d,10d,50d,5d));
        original.setInstructions(List.of("Ugotuj 400 g ryżu przez 10 minut."));
        var library=recipes.saveRecipeDto(original,email);var settings=settings(1);
        var seeded=new Create(settings.requestId(),settings.startDate(),1,2,settings.mealTypes(),settings.stores(),null,"pl",45,
                settings.planningMode(),settings.budgetMode(),settings.shopping(),List.of(new SavedMeal(settings.startDate(),MealType.LUNCH,library.getId(),3)));
        var plan=cycle.createSimple(email,seeded).view();
        assertThat(calls.get()).isZero();assertThat(workspace.current(email).activePlanId()).isEqualTo(plan.id());
        var slot=plan.plan().slots().get(0);assertThat(slot.recipe().getServings()).isEqualTo(4);
        assertThat(slot.recipe().getIngredients().get(0).getAmount()).isEqualTo(400);
        assertThat(cycle.previewShopping(email,plan.id()).items().get(0).amount()).isEqualTo(300);
        var save=new PlannerRecipeService.Export(plan.version(),UUID.randomUUID(),"Moje trzy porcje "+UUID.randomUUID());
        var exported=plannerRecipes.save(email,plan.id(),slot.id(),save);
        assertThat(plannerRecipes.save(email,plan.id(),slot.id(),save).getId()).isEqualTo(exported.getId());
        assertThat(exported.getServings()).isEqualTo(3);assertThat(exported.getIngredients().get(0).getAmount()).isEqualTo(300);
        assertThat(exported.getInstructions()).containsExactly("Ugotuj 300 g ryżu przez 10 minut.");
        assertThat(exported.getNutrition()).isEqualTo(original.getNutrition());
        assertThat(exported.getVisibility()).isEqualTo(RecipeVisibility.PRIVATE);
        plan=plannerRecipes.add(email,plan.id(),slot.id(),new PlannerRecipeService.Import(plan.version(),UUID.randomUUID(),exported.getId(),5,true));
        assertThat(cycle.previewShopping(email,plan.id()).items().get(0).amount()).isEqualTo(500);
        assertThat(calls.get()).isZero();
        var copy=recipe("Tylko w jadłospisie",900);
        plan=cycle.editSimple(email,plan.id(),new BatchChange(plan.version(),UUID.randomUUID(),"RECIPE",slot.id(),null,2,copy,false,false,null));
        assertThat(recipes.getRecipeByIdentifier(exported.getId().toString(),email).getIngredients().get(0).getAmount()).isEqualTo(300);
        assertThat(recipes.getRecipeByIdentifier(library.getId().toString(),email).getIngredients().get(0).getAmount()).isEqualTo(400);
    }

    @Test void uncertainHomeConfirmationIsListScopedAndChecksStockFingerprint() {
        var stockItem=rice(null,QuantityAccuracy.UNKNOWN);
        var plan=generate(cycle.createSimple(email,settings(1)).view(),0);
        var preview=checklists.preview(email,plan.id());var row=preview.items().get(0);
        assertThat(row.needsReview()).isTrue();assertThat(row.amount()).isEqualTo(300);
        var stale=new ShoppingChecklistService.CreateChecklist(plan.version(),UUID.randomUUID(),List.of(new ShoppingChecklistService.StockChoice(row.key(),"HOME",null,null)),"old-stock");
        assertThatThrownBy(()->checklists.create(email,plan.id(),stale)).hasMessageContaining("Home stock changed");
        var input=new ShoppingChecklistService.CreateChecklist(plan.version(),UUID.randomUUID(),List.of(new ShoppingChecklistService.StockChoice(row.key(),"HOME",null,null)),preview.inventoryFingerprint());
        var saved=checklists.create(email,plan.id(),input);
        assertThat(saved.plan().shopping().items()).isEmpty();
        assertThat(checklists.create(email,plan.id(),input).version()).isEqualTo(saved.version());
        assertThat(fridge.findById(stockItem.getId()).orElseThrow().getAmount()).isNull();assertThat(trips.list(email)).isEmpty();
    }

    @Test void shoppingDetailsAreSnapshotsAndManualCorrectionDoesNotRewriteMeals() {
        rice(100d,QuantityAccuracy.EXACT);
        var plan=cycle.createSimple(email,settings(2)).view();plan=generate(plan,0);plan=generate(plan,1);
        plan=checklists.create(email,plan.id(),new Generate(plan.version(),UUID.randomUUID()));
        var row=plan.plan().shopping().items().get(0);
        assertThat(row.amount()).isEqualTo(500);assertThat(row.usedFromFridge()).isEqualTo(100);
        assertThat(row.meals()).hasSize(2);assertThat(row.meals()).allSatisfy(meal->assertThat(meal.amount()).isEqualTo(300));
        var frozen=plan.plan().shopping();var first=plan.plan().slots().get(0);
        plan=cycle.editSimple(email,plan.id(),new BatchChange(plan.version(),UUID.randomUUID(),"RECIPE",first.id(),null,2,recipe("Zmienione danie",700),false,false,null));
        assertThat(plan.plan().shopping()).isEqualTo(frozen);
        plan=checklists.change(email,plan.id(),new ShoppingChecklistService.Command(plan.version(),UUID.randomUUID(),"EDIT",row.key(),row.name(),250d,"g",null));
        assertThat(plan.plan().shopping().items().get(0).meals()).isEqualTo(row.meals());
        assertThat(plan.plan().slots().get(0).recipe().getIngredients().get(0).getAmount()).isEqualTo(700);
    }

    @Test void knownFixedPackageIsOnlyAdviceAndDoesNotRoundShoppingQuantity() {
        owner.setRole(Role.ADMIN);owner=users.saveAndFlush(owner);
        var ingredient=ingredients.findByNameIgnoreCase("ryż").orElseThrow();
        var today=LocalDate.now(ZoneId.of("Europe/Warsaw"));
        storeOffers.publish(UUID.randomUUID(),new StoreOfferDto.Publish(0,Store.LIDL,ingredient.getId(),"Ryż w opakowaniu",new java.math.BigDecimal("400"),"g",new java.math.BigDecimal("5.00"),
                1,1,null,false,today,today.plusDays(2),"https://www.lidl.pl/","Potwierdzone opakowanie",Instant.now(),true,true,true));
        var saved=recipes.saveRecipeDto(recipe("Ryż na 650 g "+UUID.randomUUID(),650),email);var settings=settings(1);
        var seeded=new Create(settings.requestId(),settings.startDate(),1,2,settings.mealTypes(),settings.stores(),null,"pl",45,
                settings.planningMode(),settings.budgetMode(),settings.shopping(),List.of(new SavedMeal(settings.startDate(),MealType.LUNCH,saved.getId(),2)));
        var plan=cycle.createSimple(email,seeded).view();
        plan=checklists.create(email,plan.id(),new Generate(plan.version(),UUID.randomUUID()));
        var row=plan.plan().shopping().items().get(0);
        assertThat(row.amount()).isEqualTo(650);assertThat(row.packageHint()).isNotNull();
        assertThat(row.packageHint().packageAmount()).isEqualTo(400);assertThat(row.packageHint().packages()).isEqualTo(2);
        assertThat(row.packageHint().leftoverAmount()).isEqualTo(150);assertThat(row.meals().get(0).amount()).isEqualTo(650);
    }

    @Test void aiAttemptBudgetPersistsAcrossReservationReleaseAndResume() {
        var operation=UUID.randomUUID();quotas.reserve(email,operation);
        quotas.consumeProviderAttempt(email,operation);quotas.consumeProviderAttempt(email,operation);
        assertThatThrownBy(()->quotas.consumeProviderAttempt(email,operation)).hasMessageContaining("two AI attempts");
        quotas.release(email,operation);quotas.reserve(email,operation);
        assertThatThrownBy(()->quotas.consumeProviderAttempt(email,operation)).hasMessageContaining("two AI attempts");
        quotas.release(email,operation);
    }

    @Test void generationRepairsOnlyOnceAndSuppliesTheSpecificError() {
        var bad=recipe("Naprawiany ryż",300);bad.setInstructions(List.of("Usmaż kurczaka, następnie ugotuj ryż."));
        var good=recipe("Naprawiany ryż",300);
        when(gemini.generateRecipes(any(RecipeGenerationRequestDto.class),any())).thenReturn(json.writeValueAsString(bad),json.writeValueAsString(good));
        var plan=generate(cycle.createSimple(email,settings(1)).view(),0);
        assertThat(plan.plan().slots().get(0).recipe().getName()).isEqualTo("Naprawiany ryż");
        var requests=org.mockito.ArgumentCaptor.forClass(RecipeGenerationRequestDto.class);
        verify(gemini,times(2)).generateRecipes(requests.capture(),any());
        assertThat(requests.getValue().getRequestText()).contains("kurczak","Previous recipe");
    }

    @Test void frozenChecklistSurvivesMealStockChangesAndCommandReplays() throws Exception {
        var stockItem=rice(200d,QuantityAccuracy.EXACT);
        var p=generate(cycle.createSimple(email,settings(1)).view(),0);
        assertThat(p.plan().shopping()).isNull();
        var create=new Generate(p.version(),UUID.randomUUID());
        p=checklists.create(email,p.id(),create);
        assertThat(p.plan().shopping().frozen()).isTrue();
        var row=p.plan().shopping().items().get(0);
        assertThat(row.amount()).isEqualTo(100d);
        var check=new ShoppingChecklistService.Command(p.version(),UUID.randomUUID(),"CHECK",row.key(),null,null,null,true);
        p=checklists.change(email,p.id(),check);
        assertThat(checklists.change(email,p.id(),check).version()).isEqualTo(p.version());
        var original=p.plan().shopping();
        stockItem.setAmount(0d);fridge.saveAndFlush(stockItem);
        p=cycle.editSimple(email,p.id(),new BatchChange(p.version(),UUID.randomUUID(),"RECIPE",p.plan().slots().get(0).id(),null,2,
                recipe("Zmieniony przepis",900),false,false,null));
        assertThat(p.plan().shopping()).isEqualTo(original);
        assertThat(cycle.previewShopping(email,p.id())).isEqualTo(original);
        checklists.create(email,p.id(),create);
        assertThat(plans.get(email,p.id()).plan().shopping()).isEqualTo(original);

        var edit=new ShoppingChecklistService.Command(p.version(),UUID.randomUUID(),"EDIT",row.key(),"Ryż poprawiony",150d,"g",null);
        mvc.perform(post("/v4/meal-plans/"+p.id()+"/checklist/items").with(user(email).roles("USER")).with(csrf())
                .contentType("application/json").content(json.writeValueAsString(edit)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.plan.shopping.items[0].amount").value(150));
        p=plans.get(email,p.id());
        assertThat(p.plan().shopping().items().get(0).amount()).isEqualTo(150d);
        assertThat(p.plan().shopping().checkedKeys()).containsExactly(row.key());
        assertThat(p.plan().slots().get(0).recipe().getIngredients().get(0).getAmount()).isEqualTo(900d);
        assertThat(trips.list(email)).isEmpty();
        assertThat(stock()).isZero();

        mvc.perform(post("/v4/meal-plans/"+p.id()+"/checklist/items").with(user("other@example.com").roles("USER")).with(csrf())
                .contentType("application/json").content(json.writeValueAsString(edit))).andExpect(status().is4xxClientError());
        var removed=checklists.change(email,p.id(),new ShoppingChecklistService.Command(p.version(),UUID.randomUUID(),"REMOVE",row.key(),null,null,null,null));
        assertThat(removed.plan().shopping().items()).isEmpty();
        assertThat(removed.plan().shopping().checkedKeys()).isEmpty();
    }

    @Test void singleActivePlanSurvivesInterruptedReplacementAndCarriesOnlyOutstandingExtras() {
        var first=generate(cycle.createSimple(email,settings(1)).view(),0);
        first=checklists.create(email,first.id(),new Generate(first.version(),UUID.randomUUID()));
        var soap=new ShoppingChecklistService.Command(first.version(),UUID.randomUUID(),"ADD",null,"Płyn do naczyń",null,null,null);
        first=checklists.change(email,first.id(),soap);
        checklists.change(email,first.id(),soap);
        first=checklists.change(email,first.id(),new ShoppingChecklistService.Command(first.version(),UUID.randomUUID(),"ADD",null,"Kawa",1d,"szt.",null));
        var coffee=first.plan().shopping().items().stream().filter(i->i.name().equals("Kawa")).findFirst().orElseThrow();
        first=checklists.change(email,first.id(),new ShoppingChecklistService.Command(first.version(),UUID.randomUUID(),"CHECK",coffee.key(),null,null,null,true));
        var originalId=first.id();
        assertThat(workspace.current(email).activePlanId()).isEqualTo(originalId);
        var replacement=cycle.createSimple(email,settings(2)).view();
        assertThat(workspace.current(email).activePlanId()).isEqualTo(originalId);
        assertThat(workspace.current(email).preparingPlanId()).isEqualTo(replacement.id());
        assertThatThrownBy(()->cycle.createSimple(email,settings(1))).hasMessageContaining("Finish preparing");
        replacement=generate(replacement,0);
        assertThat(workspace.current(email).activePlanId()).isEqualTo(originalId);
        replacement=generate(replacement,1);
        assertThat(workspace.current(email).activePlanId()).isEqualTo(replacement.id());
        assertThat(workspace.current(email).preparingPlanId()).isNull();
        replacement=checklists.create(email,replacement.id(),new Generate(replacement.version(),UUID.randomUUID()));
        assertThat(replacement.plan().shopping().items().stream().filter(ShoppingItem::manual).map(ShoppingItem::name)).containsExactly("Płyn do naczyń");
        assertThat(plans.get(email,originalId).plan().shopping().items()).hasSize(3);
        assertThat(plans.list(email)).hasSize(2);
    }
    @Test void simpleStartQueuesOneJobAndReplaysTheSamePlan() throws Exception {
        var input = settings(1);
        for (int attempt = 0; attempt < 2; attempt++) {
            mvc.perform(post("/v4/meal-plans/start-simple").with(user(email).roles("USER")).with(csrf())
                    .contentType("application/json").content(json.writeValueAsString(input)))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.view.plan.schemaVersion").value(5));
        }
        assertThat(plans.list(email)).singleElement().extracting(Summary::schemaVersion).isEqualTo(5);
        assertThat(jobs.latest(email, input.requestId()).status()).isEqualTo("QUEUED");
    }

    @Test void workerCompletionPromotesThePreparedPlanWithoutRequiringAPageRead() {
        var started=cycle.createSimple(email,settings(1));
        var job=jobs.start(email,started.view().id(),new Generate(started.view().version(),started.generationId()));
        new MealPlanJobWorker(jobs,jobRepository,plans,generation).execute(jobs.claim(job.id()));
        var stored=workspaces.findById(owner.getId()).orElseThrow();
        assertThat(stored.getActivePlanId()).isEqualTo(started.view().id());
        assertThat(stored.getPreparingPlanId()).isNull();
    }

    @Test void freezingAnExistingChecklistPreservesItsMarksAndBulkExtrasReplayOnce() {
        var plan=generate(cycle.createSimple(email,settings(1)).view(),0);
        var row=cycle.previewShopping(email,plan.id()).items().get(0);
        plan=plans.checkShopping(email,plan.id(),new Check(plan.version(),row.key(),true));
        plan=checklists.create(email,plan.id(),new Generate(plan.version(),UUID.randomUUID()));
        assertThat(plan.plan().shopping().checkedKeys()).containsExactly(row.key());
        var extras=new ShoppingChecklistService.Extras(plan.version(),UUID.randomUUID(),List.of(
                new ShoppingChecklistService.Extra("Kawa",null,null),new ShoppingChecklistService.Extra("Chleb",2d,"szt.")));
        plan=checklists.addExtras(email,plan.id(),extras);
        assertThat(checklists.addExtras(email,plan.id(),extras).version()).isEqualTo(plan.version());
        assertThat(plan.plan().shopping().items()).hasSize(3);
        assertThat(plan.plan().shopping().items().stream().filter(ShoppingItem::manual).map(ShoppingItem::name)).containsExactly("Kawa","Chleb");
    }

    @Test void simpleChecklistPersistsAcrossReloadAndRecalculatesAfterEdit() throws Exception {
        rice(200d, QuantityAccuracy.EXACT);
        var plan = generate(cycle.createSimple(email, settings(1)).view(), 0);
        var slot = plan.plan().slots().get(0);
        var row = cycle.previewShopping(email, plan.id()).items().get(0);
        assertThat(row.amount()).isEqualTo(100d);
        plan = plans.checkShopping(email, plan.id(), new Check(plan.version(), row.key(), true));
        assertThat(cycle.previewShopping(email, plan.id()).checkedKeys()).containsExactly(row.key());

        var edit = new BatchChange(plan.version(), UUID.randomUUID(), "RECIPE", slot.id(), null, 2,
                recipe("Nowa nazwa", 300), false, false, null);
        plan = cycle.editSimple(email, plan.id(), edit);
        assertThat(cycle.previewShopping(email, plan.id()).checkedKeys()).containsExactly(row.key());
        assertThat(cycle.editSimple(email, plan.id(), edit).version()).isEqualTo(plan.version());

        var larger = recipe("Nowa nazwa", 500);
        larger.setServings(4);
        var portions = new BatchChange(plan.version(), UUID.randomUUID(), "RECIPE", slot.id(), null, 4,
                larger, false, false, null);
        mvc.perform(post("/v4/meal-plans/" + plan.id() + "/simple-meal").with(user(email).roles("USER")).with(csrf())
                .contentType("application/json").content(json.writeValueAsString(portions)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.plan.slots[0].servings").value(4));
        var shopping = cycle.previewShopping(email, plan.id());
        assertThat(shopping.items().get(0).amount()).isEqualTo(300d);
        assertThat(shopping.checkedKeys()).isEmpty();
        assertThat(stock()).isEqualTo(200d);
        assertThat(trips.list(email)).isEmpty();
    }

    @Test void queuedGenerationPreventsChangesToSimplePlan() throws Exception {
        var plan = generate(cycle.createSimple(email, settings(2)).view(), 0);
        var row = cycle.previewShopping(email, plan.id()).items().get(0);
        var slotId = plan.plan().slots().get(0).id();
        var job = jobs.start(email, plan.id(), new Generate(plan.version(), UUID.randomUUID()));
        var check = new Check(plan.version(), row.key(), true);
        var edit = new BatchChange(plan.version(), UUID.randomUUID(), "SKIP", slotId, null, null, null, false, false, null);

        mvc.perform(post("/v4/meal-plans/" + plan.id() + "/shopping-list/check").with(user(email).roles("USER")).with(csrf())
                .contentType("application/json").content(json.writeValueAsString(check)))
                .andExpect(status().isConflict());
        mvc.perform(post("/v4/meal-plans/" + plan.id() + "/simple-meal").with(user(email).roles("USER")).with(csrf())
                .contentType("application/json").content(json.writeValueAsString(edit)))
                .andExpect(status().isConflict());
        assertThat(plans.get(email, plan.id()).version()).isEqualTo(plan.version());

        jobs.cancel(email, plan.id(), job.id());
        assertThat(plans.checkShopping(email, plan.id(), check).plan().shopping().checkedKeys()).containsExactly(row.key());
    }

    @Test void shoppingVisitWaitsForQueuedWeekGeneration() throws Exception {
        var started = cycle.create(email, new Start(settings(2), List.of(), Set.of()));
        var plan = generate(started.view(), 0);
        var job = jobs.start(email, plan.id(), new Generate(plan.version(), UUID.randomUUID()));
        assertThat(job.status()).isEqualTo("QUEUED");
        var request = new Prepare(plan.version(), UUID.randomUUID(), Set.of());
        var endpoint = "/v4/meal-plans/" + plan.id() + "/trips";

        mvc.perform(post(endpoint).with(user(email).roles("USER")).with(csrf())
                .contentType("application/json").content(json.writeValueAsString(request)))
                .andExpect(status().isConflict());
        assertThat(trips.list(email)).isEmpty();

        new MealPlanJobWorker(jobs, jobRepository, plans, generation).execute(jobs.claim(job.id()));
        var ready = plans.get(email, plan.id());
        var visit = trips.prepare(email, plan.id(), new Prepare(ready.version(), UUID.randomUUID(), Set.of()));
        assertThat(visit.trip().lines()).singleElement().extracting(TripLine::toBuy).isEqualTo(600d);
    }

    @Test void simpleChecklistDoesNotDeductEstimatedStock() {
        rice(200d, QuantityAccuracy.ESTIMATED);
        var plan = generate(cycle.createSimple(email, settings(1)).view(), 0);
        var item = cycle.previewShopping(email, plan.id()).items().get(0);
        assertThat(item.needsReview()).isTrue();
        assertThat(item.amount()).isEqualTo(300d);
        assertThat(item.usedFromFridge()).isZero();
    }

    @Test void simpleMealCanBeSwappedSkippedAndRestored() {
        var plan = generate(cycle.createSimple(email, settings(1)).view(), 0);
        var original = plan.plan().slots().get(0);
        var proposed = revisions.replacementPreview(email, plan.id(), new BatchChange(plan.version(), UUID.randomUUID(),
                "RECIPE", original.id(), null, null, null, false, false, null));
        plan = cycle.apply(email, plan.id(), new WeekCycleService.Apply(plan.version(), UUID.randomUUID(), proposed.id()));
        var replacement = plan.plan().slots().get(0).recipe();
        assertThat(replacement.getName()).isNotEqualTo(original.recipe().getName());

        plan = cycle.editSimple(email, plan.id(), new BatchChange(plan.version(), UUID.randomUUID(),
                "SKIP", original.id(), null, null, null, false, false, null));
        assertThat(cycle.previewShopping(email, plan.id()).items()).isEmpty();
        plan = plans.change(email, plan.id(), original.id(), new Change(plan.version(), Action.RESTORE, null));
        assertThat(plan.plan().slots().get(0).recipe()).isEqualTo(replacement);
        assertThat(cycle.previewShopping(email, plan.id()).items()).hasSize(1);
    }
    @Test void stockReviewIsDurableVersionedAndNeverChangesTheFridge() throws Exception {
        var item=rice(null,QuantityAccuracy.UNKNOWN);
        var p=generate(cycle.create(email,new Start(settings(1),List.of(),Set.of())).view(),0);
        var trip=trips.prepare(email,p.id(),new Prepare(p.version(),UUID.randomUUID(),Set.of()));
        var line=trip.trip().lines().get(0);assertThat(line.needsReview()).isTrue();
        var home=new StockReview(trip.version(),UUID.randomUUID(),"HOME",null,null);
        var saved=trips.reviewStock(email,trip.id(),line.id(),home);
        assertThat(saved.trip().lines().get(0).toBuy()).isZero();assertThat(saved.trip().lines().get(0).needsReview()).isFalse();
        assertThat(trips.reviewStock(email,trip.id(),line.id(),home).version()).isEqualTo(saved.version());
        assertThat(fridge.findById(item.getId()).orElseThrow().getAmount()).isNull();
        assertThat(cycle.previewShopping(email,p.id()).items().get(0).needsReview()).isTrue();
        var bought=trips.reviewStock(email,trip.id(),line.id(),new StockReview(saved.version(),UUID.randomUUID(),"BUY",125d,"g"));
        assertThat(bought.trip().lines().get(0).toBuy()).isEqualTo(125d);assertThat(bought.trip().lines().get(0).suggestedAmount()).isEqualTo(125d);
        assertThat(bought.trip().lines().get(0).state()).isEqualTo("NEEDED");
        assertThatThrownBy(()->trips.reviewStock(email,trip.id(),line.id(),new StockReview(trip.version(),UUID.randomUUID(),"HOME",null,null))).hasMessageContaining("Changed");
        var endpoint="/v4/shopping-trips/"+trip.id()+"/lines/"+line.id()+"/stock";
        for(var input:List.of(new StockReview(bought.version(),UUID.randomUUID(),"BUY",null,"g"),new StockReview(bought.version(),UUID.randomUUID(),"BUY",0d,"g"),new StockReview(bought.version(),UUID.randomUUID(),"BUY",1d,"ml"))) {
            mvc.perform(post(endpoint).with(user(email).roles("USER")).with(csrf()).contentType("application/json").content(json.writeValueAsString(input))).andExpect(status().isBadRequest());
        }
        var alien=new User();alien.setEmail(UUID.randomUUID()+"@example.com");alien.setRole(Role.USER);alien=users.saveAndFlush(alien);
        mvc.perform(post(endpoint).with(user(alien.getEmail()).roles("USER")).with(csrf()).contentType("application/json").content(json.writeValueAsString(new StockReview(bought.version(),UUID.randomUUID(),"HOME",null,null)))).andExpect(status().isNotFound());
        var completed=trips.confirm(email,trip.id(),new Confirm(bought.version(),UUID.randomUUID(),List.of()));
        assertThatThrownBy(()->trips.reviewStock(email,trip.id(),line.id(),new StockReview(completed.version(),UUID.randomUUID(),"HOME",null,null))).hasMessageContaining("complete");
        assertThat(trips.get(email,trip.id()).trip()).isEqualTo(completed.trip());
    }

    @Test void recheckingAnUnknownQuantityPreservesIt() throws Exception {
        var plan = cycle.create(email, new Start(settings(1), List.of(), Set.of())).view();
        var slotId = plan.plan().slots().get(0).id();
        var generationId = UUID.randomUUID();
        var work = plans.beginGeneration(email, plan.id(), slotId, new Generate(plan.version(), generationId));
        plan = plans.finishGeneration(email, plan.id(), slotId, generationId, work.view().version(), recipe("Starszy przepis", 0));
        var trip = trips.prepare(email, plan.id(), new Prepare(plan.version(), UUID.randomUUID(), Set.of()));
        var line = trip.trip().lines().get(0);
        assertThat(line.toBuy()).isNull();
        trip = trips.changeLine(email, trip.id(), line.id(), new LineChange(trip.version(), UUID.randomUUID(), "IN_BASKET"));

        var recheck = new StockReview(trip.version(), UUID.randomUUID(), "CHECK", null, null);
        mvc.perform(post("/v4/shopping-trips/" + trip.id() + "/lines/" + line.id() + "/stock")
                .with(user(email).roles("USER")).with(csrf())
                .contentType("application/json").content(json.writeValueAsString(recheck)))
                .andExpect(status().isOk());

        var saved = trips.get(email, trip.id()).trip().lines().get(0);
        assertThat(saved.toBuy()).isNull();
        assertThat(saved.suggestedAmount()).isNull();
        assertThat(saved.needsReview()).isTrue();
        assertThat(saved.state()).isEqualTo("NEEDED");
    }

    @Test void keepingAMealForReplanningDoesNotBlockItsCookedPortionManagement() {
        rice(500d,QuantityAccuracy.EXACT);
        var p=generate(cycle.create(email,new Start(settings(1),List.of(),Set.of())).view(),0);
        var slotId=p.plan().slots().get(0).id();
        p=plans.change(email,p.id(),slotId,new Change(p.version(),Action.LOCK,null));
        var planned=p;
        assertThatThrownBy(()->change(planned,new BatchChange(planned.version(),UUID.randomUUID(),"RELEASE",slotId,null,null,null,false,false,null))).hasMessageContaining("Unlock");
        var preview=cycle.cookingPreview(email,p.id(),slotId,2);
        p=cycle.cook(email,p.id(),slotId,new Cook(p.version(),UUID.randomUUID(),2,true,preview.inventoryFingerprint()));
        assertThat(stock()).isEqualTo(200d);
        p=change(p,new BatchChange(p.version(),UUID.randomUUID(),"STORE",slotId,null,null,null,false,false,"FROZEN"));
        assertThat(p.plan().slots().get(0).locked()).isTrue();
        assertThat(support.forSlot(p.plan(),slotId).storage()).isEqualTo("FROZEN");
        p=change(p,new BatchChange(p.version(),UUID.randomUUID(),"RELEASE",slotId,null,null,null,false,false,null));
        assertThat(p.plan().slots().get(0).recipe()).isNull();
        assertThat(stock()).isEqualTo(200d);
    }
    @Test void bilingualRequirementsShoppingAndCookingUseTheSameStockBalance() {
        var salt=new FridgeIngredient(null,"sól",null,5d,Unit.GRAMS,owner);salt.setQuantityAccuracy(QuantityAccuracy.EXACT);fridge.saveAndFlush(salt);
        var english=recipe("Danie pierwsze",8);english.setIngredients(List.of(new RecipeIngredientDto("Salt",8,"g")));
        var polish=recipe("Danie drugie",4);polish.setIngredients(List.of(new RecipeIngredientDto("sól",4,"g")));
        english.setInstructions(List.of("Wymieszaj składniki."));polish.setInstructions(List.of("Wymieszaj składniki."));
        when(gemini.generateRecipes(any(RecipeGenerationRequestDto.class),any())).thenReturn(json.writeValueAsString(english),json.writeValueAsString(polish));
        var p=cycle.create(email,new Start(settings(2),List.of(),Set.of())).view();p=generate(p,0);p=generate(p,1);
        var needs=cycle.previewShopping(email,p.id());assertThat(needs.items()).hasSize(1);
        assertThat(needs.items().get(0).name()).isEqualTo("sól");assertThat(needs.items().get(0).amount()).isEqualTo(7d);assertThat(needs.items().get(0).usedFromFridge()).isEqualTo(5d);
        var trip=trips.prepare(email,p.id(),new Prepare(p.version(),UUID.randomUUID(),Set.of()));
        assertThat(trip.trip().lines()).hasSize(1);assertThat(trip.trip().lines().get(0).toBuy()).isEqualTo(7d);
        trip=trips.addLine(email,trip.id(),new AddLine(trip.version(),UUID.randomUUID(),"Ręczny dodatek",null,null));
        var manualLine=trip.trip().lines().stream().filter(l->!l.source().equals("PLAN")).findFirst().orElseThrow();
        var manualId=manualLine.id();
        // Simulate an already saved list from before reviewed equivalents were consolidated.
        var oldEnglish=new TripLine(UUID.randomUUID(),"PLAN",null,"old-en","Salt",8d,0d,8d,"g",false,List.of(p.plan().slots().get(0).id()),"IN_BASKET",null,null,false,null,null,8d,"OTHER");
        var oldPolish=new TripLine(UUID.randomUUID(),"PLAN",null,"old-pl","sól",4d,4d,0d,"g",false,List.of(p.plan().slots().get(1).id()),"NEEDED",null,null,false,null,null,0d,"OTHER");
        var entity=tripRepository.findById(trip.id()).orElseThrow();entity.setDocument(json.writeValueAsString(new TripDocument(List.of(oldEnglish,oldPolish,manualLine),null,null)));tripRepository.saveAndFlush(entity);
        trip=trips.prepare(email,p.id(),new Prepare(p.version(),UUID.randomUUID(),Set.of()));
        assertThat(trip.trip().lines()).hasSize(2);assertThat(trip.trip().lines()).anyMatch(l->l.id().equals(manualId));
        var consolidated=trip.trip().lines().stream().filter(l->l.source().equals("PLAN")).findFirst().orElseThrow();
        assertThat(consolidated.id()).isEqualTo(oldEnglish.id());assertThat(consolidated.toBuy()).isEqualTo(7d);assertThat(consolidated.state()).isEqualTo("NEEDED");
        var batch=support.forSlot(p.plan(),p.plan().slots().get(0).id());
        var cooking=cycle.cookingPreview(email,p.id(),batch.id(),2);
        assertThat(cooking.changes()).hasSize(1);assertThat(cooking.changes().get(0).getAmount()).isEqualTo(5d);
        cycle.cook(email,p.id(),batch.id(),new Cook(p.version(),UUID.randomUUID(),2,true,cooking.inventoryFingerprint()));
        assertThat(stock()).isZero();
        assertThat(cycle.previewShopping(email,p.id()).items().get(0).amount()).isEqualTo(4d);
    }
    @Test void backgroundGenerationReadsPersistedDislikedIngredients() {
        owner.setUserPreferences(new UserPreferences(owner.getId(),owner,Diet.NONE,new ArrayList<>(List.of(Diet.NONE)),new ArrayList<>(List.of("seler"))));
        users.saveAndFlush(owner);
        var p=cycle.create(email,new Start(settings(1),List.of(),Set.of())).view();
        p=generate(p,0);
        assertThat(p.plan().slots().get(0).recipe()).isNotNull();
        verify(gemini).generateRecipes(any(),argThat(prefs -> Arrays.asList(prefs.getDislikedIngredients()).contains("seler")));
    }
    @Test void partialCatalogDoesNotBlockV4Meals() {
        var s=settings(1);
        var input=new Create(s.requestId(),s.startDate(),1,s.servings(),Set.of(MealType.BREAKFAST),s.stores(),s.budget(),s.locale(),s.maxMinutes(),PlanningMode.PROMOTIONS_FIRST,s.budgetMode(),s.shopping());
        var p=cycle.create(email,new Start(input,List.of(),Set.of())).view();
        p=generate(p,0);
        assertThat(p.plan().slots().get(0).recipe()).isNotNull();
        assertThat(cycle.previewShopping(email,p.id()).items()).isNotEmpty();
        verify(gemini).generateRecipes(argThat(r -> r.getPlanningIngredients().isEmpty() && r.getRequestText().contains("Missing prices must not prevent planning")),any());
    }
    @Test void supportsBreakfastLunchAndDinnerForSelectedDays() {
        var s=settings(3);
        var input=new Create(s.requestId(),s.startDate(),3,s.servings(),Set.of(MealType.BREAKFAST,MealType.LUNCH,MealType.DINNER),s.stores(),s.budget(),s.locale(),s.maxMinutes(),s.planningMode(),s.budgetMode(),s.shopping());
        var p=cycle.create(email,new Start(input,List.of(),Set.of())).view();
        assertThat(p.plan().slots()).hasSize(9);
        assertThat(p.plan().slots().stream().filter(slot->slot.mealType()==MealType.BREAKFAST)).hasSize(3);
        p=generate(p,0);
        assertThat(p.plan().slots().get(0).mealType()).isEqualTo(MealType.BREAKFAST);
        assertThat(cycle.previewShopping(email,p.id()).items()).isNotEmpty();
    }
    @Test void referenceRiceBalanceAndImmutableHistory() {
        rice(200d,QuantityAccuracy.EXACT);var input=settings(7);
        var started=cycle.create(email,new Start(input,List.of(new ExceptionDay(input.startDate().plusDays(2),MealType.LUNCH,true,null),new ExceptionDay(input.startDate().plusDays(3),MealType.LUNCH,false,15)),Set.of()));
        assertThat(cycle.create(email,new Start(input,List.of(new ExceptionDay(input.startDate().plusDays(2),MealType.LUNCH,true,null),new ExceptionDay(input.startDate().plusDays(3),MealType.LUNCH,false,15)),Set.of()))).isEqualTo(started);
        var p=generate(started.view(),0);p=change(p,share(p,0,1));
        var shopping=cycle.previewShopping(email,p.id());assertThat(shopping.items()).hasSize(1);assertThat(shopping.items().get(0).amount()).isEqualTo(400d);assertThat(shopping.items().get(0).usedFromFridge()).isEqualTo(200d);
        p=itemPrices.save(email,p.id(),new StoreOfferDto.PriceInput(p.version(),shopping.items().get(0).key(),Store.LIDL,LocalDate.now(),new java.math.BigDecimal("500"),new java.math.BigDecimal("3.00")));
        var quote=pricing.preview(email,p.id(),new StoreOfferDto.QuoteRequest(p.version(),LocalDate.now(),Set.of(),Set.of()));
        var priced=quote.baskets().stream().filter(b->b.option().equals("LIDL")).findFirst().orElseThrow().items().get(0);
        assertThat(priced.packages()).isEqualByComparingTo("1");assertThat(priced.purchasedAmount()).isEqualByComparingTo("500");assertThat(priced.leftoverAmount()).isEqualByComparingTo("100");
        p=plans.selectBasket(email,p.id(),p.version(),"LIDL",quote);
        var soap=new ShoppingListItem();soap.setUser(owner);soap.setClientItemId(UUID.randomUUID().toString());soap.setName("detergent");soap.setCreatedAt(Instant.now());soap=manual.saveAndFlush(soap);
        var t=trips.prepare(email,p.id(),new Prepare(p.version(),UUID.randomUUID(),Set.of(soap.getId())));assertThat(t.trip().lines()).extracting(TripLine::name).containsExactlyInAnyOrder("ryż","detergent");
        var line=t.trip().lines().stream().filter(l->l.name().equals("ryż")).findFirst().orElseThrow();assertThat(line.suggestedAmount()).isEqualTo(500d);assertThat(line.packages()).isEqualByComparingTo("1");
        t=trips.changeLine(email,t.id(),line.id(),new LineChange(t.version(),UUID.randomUUID(),"IN_BASKET"));assertThat(stock()).isEqualTo(200);
        var confirm=new Confirm(t.version(),UUID.randomUUID(),List.of(new Purchase(line.id(),500d,"g",true,null)));
        t=trips.confirm(email,t.id(),confirm);assertThat(stock()).isEqualTo(700);assertThat(trips.confirm(email,t.id(),confirm)).isEqualTo(t);assertThat(stock()).isEqualTo(700);
        var original=t;var batch=support.batches(p.plan()).get(0);var preview=cycle.cookingPreview(email,p.id(),batch.id(),4);
        var cook=new Cook(p.version(),UUID.randomUUID(),4,true,preview.inventoryFingerprint());p=cycle.cook(email,p.id(),batch.id(),cook);assertThat(stock()).isEqualTo(100);assertThat(cycle.cook(email,p.id(),batch.id(),cook)).isEqualTo(p);assertThat(stock()).isEqualTo(100);
        var eat=new Eat(p.version(),UUID.randomUUID(),2);p=cycle.eat(email,p.id(),p.plan().slots().get(1).id(),eat);assertThat(stock()).isEqualTo(100);
        p=generate(p,4);var replacement=cycle.preview(email,p.id(),new BatchChange(p.version(),UUID.randomUUID(),"RECIPE",p.plan().slots().get(4).id(),null,null,recipe("Nowy ryż",150),false,false,null));
        assertThat(replacement.shoppingAfter().items().get(0).amount()).isEqualTo(50d);
        p=cycle.apply(email,p.id(),new WeekCycleService.Apply(p.version(),UUID.randomUUID(),replacement.id()));
        var next=trips.prepare(email,p.id(),new Prepare(p.version(),UUID.randomUUID(),Set.of()));assertThat(next.id()).isNotEqualTo(original.id());assertThat(next.trip().lines().get(0).toBuy()).isEqualTo(50d);
        assertThat(trips.get(email,original.id())).isEqualTo(original);
        var nextWeek=cycle.create(email,new Start(settings(7),List.of(),Set.of()));assertThat(nextWeek.view().plan().cycle().exceptions()).isEmpty();assertThat(nextWeek.view().plan().cycle().batches()).isEmpty();
    }
    @Test void stalePreviewUnknownStockAndOwnershipHaveNoSideEffects() {
        var stock=rice(null,QuantityAccuracy.UNKNOWN);var p=generate(cycle.create(email,new Start(settings(2),List.of(),Set.of())).view(),0);
        assertThat(cycle.previewShopping(email,p.id()).items().get(0).needsReview()).isTrue();assertThat(cycle.previewShopping(email,p.id()).items().get(0).amount()).isEqualTo(300d);
        var preview=cycle.preview(email,p.id(),share(p,0,1));stock.setAmount(200d);stock.setQuantityAccuracy(QuantityAccuracy.EXACT);fridge.saveAndFlush(stock);
        assertThatThrownBy(()->cycle.apply(email,p.id(),new WeekCycleService.Apply(p.version(),UUID.randomUUID(),preview.id()))).hasMessageContaining("changed");
        assertThat(plans.get(email,p.id()).version()).isEqualTo(p.version());
        var alien=new User();alien.setEmail(UUID.randomUUID()+"@example.com");alien.setRole(Role.USER);alien=users.saveAndFlush(alien);final String other=alien.getEmail();
        assertThatThrownBy(()->cycle.preview(other,p.id(),share(p,0,1))).hasMessageContaining("unavailable");
        assertThatThrownBy(()->cycle.create(other,new Start(settings(1),List.of(),Set.of(stock.getId())))).hasMessageContaining("unavailable");
    }
    @Test void legacyRoutesRejectWritesAndGetHasNoMutation() throws Exception {
        var p=generate(cycle.create(email,new Start(settings(1),List.of(),Set.of())).view(),0);var auth=user(email).roles("USER");
        mvc.perform(get("/v4/meal-plans/"+p.id()+"/shopping-preview").with(auth)).andExpect(status().isOk());assertThat(plans.get(email,p.id()).version()).isEqualTo(p.version());
        mvc.perform(post("/v3/meal-plans/"+p.id()+"/accept").with(auth).with(csrf()).contentType("application/json").content(json.writeValueAsString(new Version(p.version())))).andExpect(status().isConflict());
        mvc.perform(post("/v2/meal-plans/"+p.id()+"/prices").with(auth).with(csrf()).contentType("application/json").content("{}")).andExpect(status().isConflict());
        assertThat(plans.get(email,p.id()).version()).isEqualTo(p.version());
    }
    @Test void sameIntentConcurrentCreationAndJobRetryAreIdempotent() throws Exception {
        var in=new Start(settings(2),List.of(),Set.of());var pool=Executors.newFixedThreadPool(2);
        try {var a=pool.submit(()->cycle.create(email,in));var b=pool.submit(()->cycle.create(email,in));var one=a.get(20,TimeUnit.SECONDS);assertThat(b.get(20,TimeUnit.SECONDS)).isEqualTo(one);
            var command=new Generate(one.view().version(),one.generationId());
            var preciseTime=Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS).plusNanos(123456789);
            try(var clock=mockStatic(Instant.class,CALLS_REAL_METHODS)) {
                clock.when(Instant::now).thenReturn(preciseTime);
                var j=jobs.start(email,one.view().id(),command);assertThat(jobs.start(email,one.view().id(),command)).isEqualTo(j);
            }
        }finally{pool.shutdownNow();}
    }
    @Test void occupiedMoveAndCookedHistoryAreProtected() {
        var p=generate(cycle.create(email,new Start(settings(2),List.of(),Set.of())).view(),0);p=generate(p,1);final View current=p;
        assertThatThrownBy(()->cycle.preview(email,current.id(),new BatchChange(current.version(),UUID.randomUUID(),"MOVE",current.plan().slots().get(0).id(),current.plan().slots().get(1).id(),null,null,false,false,null))).hasMessageContaining("occupied");
        var preview=cycle.cookingPreview(email,p.id(),p.plan().slots().get(0).id(),2);p=cycle.cook(email,p.id(),preview.batchId(),new Cook(p.version(),UUID.randomUUID(),2,false,preview.inventoryFingerprint()));final View cooked=p;
        assertThatThrownBy(()->cycle.preview(email,cooked.id(),new BatchChange(cooked.version(),UUID.randomUUID(),"RECIPE",cooked.plan().slots().get(0).id(),null,null,recipe("Nowy ryż",150),false,false,null))).hasMessageContaining("history");
    }
    @Test void partialImportAndSecondTabCannotDoublePurchase() {
        var p=generate(cycle.create(email,new Start(settings(1),List.of(),Set.of())).view(),0);var t=trips.prepare(email,p.id(),new Prepare(p.version(),UUID.randomUUID(),Set.of()));
        var l=t.trip().lines().get(0);var stale=t;var checked=trips.changeLine(email,t.id(),l.id(),new LineChange(t.version(),UUID.randomUUID(),"IN_BASKET"));
        assertThatThrownBy(()->trips.changeLine(email,stale.id(),l.id(),new LineChange(stale.version(),UUID.randomUUID(),"UNAVAILABLE"))).hasMessageContaining("Changed");
        var in=new Confirm(checked.version(),UUID.randomUUID(),List.of(new Purchase(l.id(),500d,"bag",true,null)));var done=trips.confirm(email,t.id(),in);
        assertThat(done.trip().lines().get(0).importStatus()).isEqualTo("SKIPPED_UNIT");assertThat(stock()).isZero();assertThat(trips.confirm(email,t.id(),in)).isEqualTo(done);
        assertThatThrownBy(()->trips.confirm(email,done.id(),new Confirm(checked.version(),in.requestId(),List.of()))).hasMessageContaining("different data");
    }
    @Test void skippedMealAndSlotLimitAffectGenerationWithoutOffers() {
        var in=settings(2);var p=cycle.create(email,new Start(in,List.of(new ExceptionDay(in.startDate(),MealType.LUNCH,true,null),new ExceptionDay(in.startDate().plusDays(1),MealType.LUNCH,false,15)),Set.of())).view();
        assertThatThrownBy(()->generate(p,0)).hasMessageContaining("restore");
        var ready=generate(p,1);assertThat(ready.plan().slots().get(1).recipe()).isNotNull();verify(gemini).generateRecipes(argThat(r->r.getPreferences().getMaxMinutes()==15),any());
    }
    @Test void predeclaredTwoDayCookingGeneratesOnceAndKeepsTimeLimit() {
        var settings=settings(2);var p=cycle.create(email,new Start(settings,List.of(new ExceptionDay(settings.startDate(),MealType.LUNCH,false,15,true)),Set.of())).view();
        var job=jobs.start(email,p.id(),new Generate(p.version(),UUID.randomUUID()));assertThat(job.total()).isEqualTo(1);
        var ready=generate(p,0);assertThat(ready.plan().slots().stream().filter(slot->slot.recipe()!=null)).hasSize(2);
        assertThat(support.batches(ready.plan())).hasSize(1);assertThat(support.batches(ready.plan()).get(0).portions()).isEqualTo(4);
        assertThat(cycle.previewShopping(email,p.id()).items().get(0).amount()).isEqualTo(600d);
        assertThat(calls.get()).isEqualTo(1);
    }
    @Test void skippedImportCanBeFinishedWithoutRepeatingSuccessAndUndoProtectsConsumption() {
        var p=generate(cycle.create(email,new Start(settings(1),List.of(),Set.of())).view(),0);
        var t=trips.prepare(email,p.id(),new Prepare(p.version(),UUID.randomUUID(),Set.of()));var l=t.trip().lines().get(0);
        t=trips.changeLine(email,t.id(),l.id(),new LineChange(t.version(),UUID.randomUUID(),"IN_BASKET"));
        t=trips.confirm(email,t.id(),new Confirm(t.version(),UUID.randomUUID(),List.of(new Purchase(l.id(),500d,"bag",true,null))));
        var retry=new Confirm(t.version(),UUID.randomUUID(),List.of(new Purchase(l.id(),500d,"g",true,null)));
        t=trips.retryImport(email,t.id(),retry);assertThat(stock()).isEqualTo(500);assertThat(trips.retryImport(email,t.id(),retry)).isEqualTo(t);assertThat(stock()).isEqualTo(500);
        var preview=cycle.cookingPreview(email,p.id(),p.plan().slots().get(0).id(),2);cycle.cook(email,p.id(),preview.batchId(),new Cook(p.version(),UUID.randomUUID(),2,true,preview.inventoryFingerprint()));
        final var done=t;assertThatThrownBy(()->trips.undoImport(email,done.id(),new Command(done.version(),UUID.randomUUID()))).hasMessageContaining("changed");assertThat(stock()).isEqualTo(200);
    }
    @Test void cookingUndoAndPartialEatingKeepRawQuantitiesSeparate() {
        rice(800d,QuantityAccuracy.EXACT);var p=generate(cycle.create(email,new Start(settings(1),List.of(),Set.of())).view(),0);var id=p.plan().slots().get(0).id();
        var preview=cycle.cookingPreview(email,p.id(),id,2);p=cycle.cook(email,p.id(),id,new Cook(p.version(),UUID.randomUUID(),2,true,preview.inventoryFingerprint()));assertThat(stock()).isEqualTo(500);
        p=cycle.undoCooking(email,p.id(),id,new Command(p.version(),UUID.randomUUID()));assertThat(stock()).isEqualTo(800);
        preview=cycle.cookingPreview(email,p.id(),id,2);p=cycle.cook(email,p.id(),id,new Cook(p.version(),UUID.randomUUID(),2,true,preview.inventoryFingerprint()));
        p=cycle.eat(email,p.id(),id,new Eat(p.version(),UUID.randomUUID(),1));assertThat(support.batches(p.plan()).get(0).allocations().get(0).eatenPortions()).isEqualTo(1);assertThat(stock()).isEqualTo(500);
        final var current=p;assertThatThrownBy(()->cycle.undoCooking(email,current.id(),id,new Command(current.version(),UUID.randomUUID()))).hasMessageContaining("Eaten");
    }

    @Test void preparedPortionsCarryToTheNextWeekWithoutRawConsumptionOrDoubleAllocation() {
        rice(800d,QuantityAccuracy.EXACT);var original=generate(cycle.create(email,new Start(settings(1),List.of(),Set.of())).view(),0);var batchId=original.plan().slots().get(0).id();
        var cp=cycle.cookingPreview(email,original.id(),batchId,4);original=cycle.cook(email,original.id(),batchId,new Cook(original.version(),UUID.randomUUID(),4,true,cp.inventoryFingerprint()));assertThat(stock()).isEqualTo(200);
        var next=cycle.create(email,new Start(settings(2),List.of(),Set.of())).view();var ready=cycle.readyPortions(email).get(0);assertThat(ready.unallocated()).isEqualTo(2);
        var assign=new PreparedPortionService.Assign(next.version(),UUID.randomUUID(),original.id(),original.version(),batchId,next.plan().slots().get(0).id(),2);
        next=portions.assign(email,next.id(),assign);assertThat(portions.assign(email,next.id(),assign)).isEqualTo(next);assertThat(cycle.previewShopping(email,next.id()).items()).isEmpty();assertThat(stock()).isEqualTo(200);
        assertThat(cycle.readyPortions(email).get(0).unallocated()).isZero();next=cycle.eat(email,next.id(),next.plan().slots().get(0).id(),new Eat(next.version(),UUID.randomUUID(),2));assertThat(stock()).isEqualTo(200);
        assertThat(cycle.readyPortions(email).get(0).remaining()).isEqualTo(2);
        final var source=plans.get(email,original.id());assertThatThrownBy(()->cycle.undoCooking(email,source.id(),batchId,new Command(source.version(),UUID.randomUUID()))).hasMessageContaining("depend");
    }

    @Test void existingRevisionWorkflowUsesBatchDemandAndRejectsStaleInventoryInV4() {
        var stock=rice(200d,QuantityAccuracy.EXACT);var p=generate(cycle.create(email,new Start(settings(2),List.of(),Set.of())).view(),0);p=change(p,share(p,0,1));
        var slotId=p.plan().slots().get(0).id();var request=new RevisionRequest(p.version(),UUID.randomUUID(),RevisionIntent.MANUAL,null,recipe("Poprawiony ryż",200),null,null,null,null);
        var preview=revisions.preview(email,p.id(),slotId,request);assertThat(preview.shoppingAfter().items().get(0).amount()).isEqualTo(200d);assertThat(preview.affectedSlots()).hasSize(2);
        stock.setAmount(100d);fridge.saveAndFlush(stock);final var stale=p;
        assertThatThrownBy(()->revisionStore.apply(email,stale.id(),slotId,new ApplyRevision(stale.version(),preview.id()))).hasMessageContaining("changed");
        var fresh=revisions.preview(email,p.id(),slotId,new RevisionRequest(p.version(),UUID.randomUUID(),RevisionIntent.MANUAL,null,recipe("Poprawiony ryż",200),null,null,null,null));
        p=revisionStore.apply(email,p.id(),slotId,new ApplyRevision(p.version(),fresh.id()));assertThat(p.plan().schemaVersion()).isEqualTo(4);assertThat(support.batches(p.plan()).get(0).portions()).isEqualTo(4);
        assertThat(p.plan().slots()).allSatisfy(slot->assertThat(slot.recipe().getName()).isEqualTo("Poprawiony ryż"));
    }

    @Test void startingV4CannotOverwriteAnExistingLegacyPlanWithAReusedId() {
        var input=settings(1);View legacy;
        var preciseTime=Instant.now().truncatedTo(java.time.temporal.ChronoUnit.SECONDS).plusNanos(123456789);
        try(var clock=mockStatic(Instant.class,CALLS_REAL_METHODS)) {
            clock.when(Instant::now).thenReturn(preciseTime);
            legacy=plans.create(email,input);
        }
        assertThatThrownBy(()->cycle.create(email,new Start(input,List.of(),Set.of()))).hasMessageContaining("already belongs");
        assertThat(plans.get(email,legacy.id())).isEqualTo(legacy);
    }

    @Test void v4CanStopAnActiveGenerationAndResumeOnlyMissingMeals() throws Exception {
        var p=cycle.create(email,new Start(settings(2),List.of(),Set.of())).view();
        var job=jobs.start(email,p.id(),new Generate(p.version(),UUID.randomUUID()));
        var work=jobs.claim(job.id());
        mvc.perform(post("/v4/meal-plans/"+p.id()+"/generations/"+job.id()+"/cancel")
            .with(user(email).roles("USER")).with(csrf()).contentType("application/json").content("{}"))
            .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("CANCELLED"));
        new MealPlanJobWorker(jobs,jobRepository,plans,generation).execute(work);
        assertThat(jobs.latest(email,p.id()).status()).isEqualTo("CANCELLED");
        assertThat(jobs.latest(email,p.id()).completed()).isEqualTo(1);
        assertThat(jobs.claim(job.id())).isNull();
        p=plans.get(email,p.id());
        assertThat(p.plan().slots().get(0).recipe()).isNotNull();
        assertThat(jobs.start(email,p.id(),new Generate(p.version(),UUID.randomUUID())).total()).isEqualTo(1);
    }

    @Test void emptyMealsCanBeSkippedRestoredAndResizedThroughPreviewAndApply() {
        var p=cycle.create(email,new Start(settings(2),List.of(),Set.of())).view();
        var id=p.plan().slots().get(0).id();
        var skip=new BatchChange(p.version(),UUID.randomUUID(),"SKIP",id,null,null,null,false,false,null);
        var preview=cycle.preview(email,p.id(),skip);
        assertThat(plans.get(email,p.id()).plan().slots().get(0).skipped()).isFalse();
        assertThat(preview.affectedSlots()).containsExactly(id);
        p=cycle.apply(email,p.id(),new WeekCycleService.Apply(p.version(),UUID.randomUUID(),preview.id()));
        assertThat(p.plan().slots().get(0).skipped()).isTrue();
        p=plans.change(email,p.id(),id,new Change(p.version(),Action.RESTORE,null));
        p=change(p,new BatchChange(p.version(),UUID.randomUUID(),"SERVINGS",id,null,3,null,false,false,null));
        assertThat(p.plan().slots().get(0).servings()).isEqualTo(3);
        assertThat(p.plan().cycle().batches()).isEmpty();
        when(gemini.generateRecipes(any(),any())).thenAnswer(call->{var recipe=recipe("Ryż dla trzech",450);recipe.setServings(3);return json.writeValueAsString(recipe);});
        p=generate(p,0);
        assertThat(p.plan().slots().get(0).servings()).isEqualTo(3);
    }

    @Test void resumingAfterSkippingAndRestoringTheSecondDayQueuesTheEmptyMeal() {
        var s=settings(2);
        var p=generate(cycle.create(email,new Start(s,List.of(new ExceptionDay(s.startDate(),MealType.LUNCH,false,null,true)),Set.of())).view(),0);
        var original=p.plan().slots().get(0).recipe();var id=p.plan().slots().get(1).id();
        p=change(p,new BatchChange(p.version(),UUID.randomUUID(),"SKIP",id,null,null,null,false,false,null));
        p=plans.change(email,p.id(),id,new Change(p.version(),Action.RESTORE,null));
        var job=jobs.start(email,p.id(),new Generate(p.version(),UUID.randomUUID()));
        assertThat(job.total()).isEqualTo(1);
        new MealPlanJobWorker(jobs,jobRepository,plans,generation).execute(jobs.claim(job.id()));
        p=plans.get(email,p.id());
        assertThat(p.plan().slots().get(1).recipe()).isNotNull();
        assertThat(p.plan().slots().get(0).recipe()).isEqualTo(original);
        assertThat(jobs.latest(email,p.id()).status()).isEqualTo("COMPLETED");
    }

    @Test void weeklyExceptionsSupportAllTwentyOneMealsAndRejectDuplicates() throws Exception {
        var s=settings(7);
        var all=new Create(s.requestId(),s.startDate(),7,2,Set.of(MealType.values()),s.stores(),null,"pl",45,s.planningMode(),s.budgetMode(),s.shopping());
        var exceptions=new ArrayList<ExceptionDay>();
        for(int day=0;day<7;day++) for(var type:MealType.values()) exceptions.add(new ExceptionDay(s.startDate().plusDays(day),type,false,15));
        mvc.perform(post("/v4/meal-plans/start").with(user(email).roles("USER")).with(csrf()).contentType("application/json")
            .content(json.writeValueAsString(new Start(all,exceptions,Set.of()))))
            .andExpect(status().isOk()).andExpect(jsonPath("$.view.plan.slots.length()").value(21))
            .andExpect(jsonPath("$.view.plan.cycle.exceptions.length()").value(21));
        var invalid=new Create(UUID.randomUUID(),all.startDate(),7,2,all.mealTypes(),all.stores(),null,"pl",45,all.planningMode(),all.budgetMode(),all.shopping());
        mvc.perform(post("/v4/meal-plans/start").with(user(email).roles("USER")).with(csrf()).contentType("application/json")
            .content(json.writeValueAsString(new Start(invalid,List.of(exceptions.get(0),exceptions.get(0)),Set.of()))))
            .andExpect(status().isBadRequest());
        exceptions.add(exceptions.get(0));
        mvc.perform(post("/v4/meal-plans/start").with(user(email).roles("USER")).with(csrf()).contentType("application/json")
            .content(json.writeValueAsString(new Start(invalid,exceptions,Set.of())))).andExpect(status().isBadRequest());
    }

    @Test void automaticSwapWithoutLibraryPreviewsAiRecipeOnceAndAppliesToBothDays() throws Exception {
        var s=settings(2);rice(200d,QuantityAccuracy.EXACT);
        var p=generate(cycle.create(email,new Start(s,List.of(new ExceptionDay(s.startDate(),MealType.LUNCH,false,15,true)),Set.of())).view(),0);
        var original=p.plan().slots().get(0).recipe();var before=p;
        var input=new BatchChange(p.version(),UUID.randomUUID(),"RECIPE",p.plan().slots().get(0).id(),null,null,null,false,false,null);
        when(gemini.generateRecipes(any(),any())).thenAnswer(call->{
            assertThat(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive()).isFalse();
            return json.writeValueAsString(recipe("Nowy ryż",150));
        });
        var request=post("/v4/meal-plans/"+p.id()+"/change-previews").with(user(email).roles("USER")).with(csrf()).contentType("application/json").content(json.writeValueAsString(input));
        var response=mvc.perform(request).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        var preview=json.readValue(response,ChangePreview.class);
        assertThat(preview.affectedSlots()).hasSize(2);
        assertThat(preview.shoppingAfter().items().get(0).amount()).isEqualTo(100d);
        assertThat(plans.get(email,p.id())).isEqualTo(before);
        assertThat(plans.get(email,p.id()).plan().slots().get(0).recipe()).isEqualTo(original);
        mvc.perform(request).andExpect(status().isOk());
        verify(gemini,times(2)).generateRecipes(any(),any());
        assertThat(users.findByEmail(email).orElseThrow().getDailyRecipeCount()).isEqualTo(2);
        p=cycle.apply(email,p.id(),new WeekCycleService.Apply(p.version(),UUID.randomUUID(),preview.id()));
        assertThat(p.plan().slots()).allSatisfy(slot->assertThat(slot.recipe().getName()).isEqualTo("Nowy ryż"));
        assertThat(support.batches(p.plan()).get(0).portions()).isEqualTo(4);
    }

    @Test void automaticSwapUsesAnAvailableLibraryRecipeWithoutChargingAi() {
        var p=generate(cycle.create(email,new Start(settings(1),List.of(),Set.of())).view(),0);
        var saved=recipes.saveRecipe(recipe("Alternatywa "+UUID.randomUUID(),150),email);
        var original=recipes.getRecipeById(saved.getId());
        var preview=revisions.replacementPreview(email,p.id(),new BatchChange(p.version(),UUID.randomUUID(),"RECIPE",p.plan().slots().get(0).id(),null,null,null,false,false,null));
        assertThat(preview.after().slots().get(0).recipe().getName()).isEqualTo(original.getName());
        assertThat(preview.after().slots().get(0).recipe().getId()).isNull();
        assertThat(users.findByEmail(email).orElseThrow().getDailyRecipeCount()).isEqualTo(1);
        verify(gemini,times(1)).generateRecipes(any(),any());
        assertThat(recipes.getRecipeById(saved.getId())).isEqualTo(original);
    }

    @Test void invalidAiSwapsRefundTheReservationAndPreserveThePlan() {
        var s=settings(1);
        var p=generate(cycle.create(email,new Start(s,List.of(new ExceptionDay(s.startDate(),MealType.LUNCH,false,15)),Set.of())).view(),0);
        var tooSlow=recipe("Za długi przepis",150);tooSlow.setTimeToPrepare("30 min");
        for(var invalid:List.of(p.plan().slots().get(0).recipe(),tooSlow)) {
            when(gemini.generateRecipes(any(),any())).thenReturn(json.writeValueAsString(invalid));
            var input=new BatchChange(p.version(),UUID.randomUUID(),"RECIPE",p.plan().slots().get(0).id(),null,null,null,false,false,null);
            assertThatThrownBy(()->revisions.replacementPreview(email,p.id(),input)).isInstanceOf(RuntimeException.class);
            assertThat(plans.get(email,p.id())).isEqualTo(p);
            assertThat(users.findByEmail(email).orElseThrow().getDailyRecipeCount()).isEqualTo(1);
        }
    }

    @Test void resumingAfterRestoringTheOriginalCookingDoesNotOverwriteTheOtherDay() {
        var s=settings(2);
        var p=generate(cycle.create(email,new Start(s,List.of(new ExceptionDay(s.startDate(),MealType.LUNCH,false,null,true)),Set.of())).view(),0);
        var remaining=p.plan().slots().get(1).recipe();var id=p.plan().slots().get(0).id();
        p=change(p,new BatchChange(p.version(),UUID.randomUUID(),"SKIP",id,null,null,null,false,false,null));
        p=plans.change(email,p.id(),id,new Change(p.version(),Action.RESTORE,null));
        var job=jobs.start(email,p.id(),new Generate(p.version(),UUID.randomUUID()));
        assertThat(job.total()).isEqualTo(1);
        new MealPlanJobWorker(jobs,jobRepository,plans,generation).execute(jobs.claim(job.id()));
        p=plans.get(email,p.id());
        assertThat(jobs.latest(email,p.id()).status()).isEqualTo("COMPLETED");
        assertThat(p.plan().slots().get(0).recipe()).isNotNull();
        assertThat(p.plan().slots().get(1).recipe()).isEqualTo(remaining);
    }

}
