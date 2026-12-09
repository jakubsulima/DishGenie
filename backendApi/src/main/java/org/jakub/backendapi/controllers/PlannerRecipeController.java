package org.jakub.backendapi.controllers;

import jakarta.validation.Valid;
import org.jakub.backendapi.dto.*;
import org.jakub.backendapi.services.PlannerRecipeService;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import java.util.UUID;

@RestController
@RequestMapping("/v4/meal-plans/{id}/slots/{slotId}/library")
public class PlannerRecipeController {
    private final PlannerRecipeService recipes;
    public PlannerRecipeController(PlannerRecipeService recipes) { this.recipes=recipes; }
    private String email(Authentication a) { return a.getPrincipal() instanceof UserDto u ? u.getEmail() : a.getName(); }
    @PostMapping public MealPlanDto.View add(Authentication a,@PathVariable UUID id,@PathVariable UUID slotId,
            @Valid @RequestBody PlannerRecipeService.Import input) { return recipes.add(email(a),id,slotId,input); }
    @PostMapping("/save") public RecipeDto save(Authentication a,@PathVariable UUID id,@PathVariable UUID slotId,
            @Valid @RequestBody PlannerRecipeService.Export input) { return recipes.save(email(a),id,slotId,input); }
}
