package org.jakub.backendapi.controllers;

import org.jakub.backendapi.dto.*;
import org.jakub.backendapi.services.RecipeService;
import org.springframework.data.domain.*;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

@RestController
public class PlannerLibraryController {
    private final RecipeService recipes;
    public PlannerLibraryController(RecipeService recipes) { this.recipes=recipes; }
    @GetMapping("/v4/planner-recipes")
    public Page<RecipeDto> list(Authentication a,@RequestParam(defaultValue="") String search,@RequestParam(defaultValue="0") int page) {
        String email=a.getPrincipal() instanceof UserDto u ? u.getEmail() : a.getName();
        return recipes.searchOwnRecipes(email,search.strip(),PageRequest.of(Math.max(0,page),20,Sort.by(Sort.Direction.DESC,"id")));
    }
}
