package org.jakub.backendapi.services;

import jakarta.validation.constraints.*;
import org.jakub.backendapi.dto.*;
import org.jakub.backendapi.dto.MealPlanDto.*;
import org.jakub.backendapi.entities.Enums.RecipeVisibility;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.http.HttpStatus;
import java.util.*;
import static org.jakub.backendapi.services.WeekCycleSupport.*;

@Service
public class PlannerRecipeService {
    public record Import(@Min(0) long version, @NotNull UUID requestId, @NotNull @Positive Long recipeId,
                         @Min(1) @Max(100) int servings, boolean replaceOccupied) {}
    public record Export(@Min(0) long version, @NotNull UUID requestId, @Size(max=160) String name) {}
    private final WeekCycleSupport s;
    private final RecipeService recipes;
    private final PlanRecipeValidationService validation;
    private final WeekCycleService cycle;
    private final MealPlanService plans;
    private final MealPlanWorkspaceService workspace;
    private final ServingScalingService scaling;
    public PlannerRecipeService(WeekCycleSupport s, RecipeService recipes, PlanRecipeValidationService validation,
            WeekCycleService cycle, MealPlanService plans, MealPlanWorkspaceService workspace, ServingScalingService scaling) {
        this.s=s; this.recipes=recipes; this.validation=validation; this.cycle=cycle; this.plans=plans; this.workspace=workspace; this.scaling=scaling;
    }
    @Transactional
    public View add(String email, UUID id, UUID slotId, Import input) {
        var owner=s.owner(email);
        return s.once(owner,input.requestId(),"library-import:"+id+":"+slotId,input,View.class,()->{
            var plan=s.owned(email,id); s.version(plan.getVersion(),input.version()); var d=s.read(plan); s.idle(d);
            plans.assertSimpleGenerationIdle(id,d);
            var current=workspace.current(email);
            if (!id.equals(current.activePlanId()) && !id.equals(current.preparingPlanId())) throw conflict("This meal plan is archived.");
            if (d.schemaVersion()!=org.jakub.backendapi.dto.MealPlanDto.SIMPLE_PLAN_SCHEMA) throw conflict("Use the current planner to add saved recipes.");
            var target=s.slot(d,slotId);
            if (target.recipe()!=null && !target.skipped() && !input.replaceOccupied()) throw conflict("Confirm replacing this meal.");
            var recipe=recipes.getRecipeByIdentifier(input.recipeId().toString(),email);
            validation.validate(email,recipe,cycle.maxMinutes(d,target),recipe.getLocale().name());
            var copy=s.json.readValue(s.json.writeValueAsString(recipe),RecipeDto.class); copy.setId(null); copy.setCanManage(false);
            var replacement=new Slot(target.id(),target.date(),target.mealType(),input.servings(),true,false,copy,null,null,null);
            var saved=s.save(plan,d.withSlots(d.slots().stream().map(slot->slot.id().equals(slotId)?replacement:slot).toList(),Status.DRAFT,d.shopping()));
            workspace.complete(email,id);
            return saved;
        });
    }
    @Transactional
    public RecipeDto save(String email, UUID id, UUID slotId, Export input) {
        var owner=s.owner(email);
        return s.once(owner,input.requestId(),"library-export:"+id+":"+slotId,input,RecipeDto.class,()->{
            var plan=s.owned(email,id); s.version(plan.getVersion(),input.version()); var d=s.read(plan); s.idle(d);
            var slot=s.slot(d,slotId);
            if (slot.recipe()==null || slot.skipped()) throw conflict("Choose a meal with a recipe.");
            var copy=scaling.scaleRecipe(slot.recipe(),slot.servings());
            copy.setId(null); copy.setVisibility(RecipeVisibility.PRIVATE); copy.setCanManage(false);
            if (input.name()!=null && !input.name().isBlank()) copy.setName(input.name().strip());
            validation.validate(email,copy,cycle.maxMinutes(d,slot),copy.getLocale().name());
            return recipes.saveRecipeDto(copy,email);
        });
    }
}
