package org.jakub.backendapi.controllers;

import jakarta.validation.Valid;
import org.jakub.backendapi.dto.MealPlanDto.*;
import org.jakub.backendapi.dto.UserDto;
import org.jakub.backendapi.services.MealPlanWorkspaceService;
import org.jakub.backendapi.services.ShoppingChecklistService;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import java.util.UUID;

@RestController
@RequestMapping("/v4/meal-plans")
public class ShoppingChecklistController {
    private final ShoppingChecklistService checklists;
    private final MealPlanWorkspaceService workspace;
    public ShoppingChecklistController(ShoppingChecklistService checklists,MealPlanWorkspaceService workspace) {
        this.checklists=checklists; this.workspace=workspace;
    }
    private String email(Authentication user) { return user.getPrincipal() instanceof UserDto dto?dto.getEmail():user.getName(); }
    @GetMapping("/workspace") public MealPlanWorkspaceService.Workspace workspace(Authentication user) { return workspace.current(email(user)); }
    @GetMapping("/{id}/checklist/preview") public ShoppingChecklistService.Preview preview(Authentication user,@PathVariable UUID id) { return checklists.preview(email(user),id); }
    @PostMapping("/{id}/checklist") public View create(Authentication user,@PathVariable UUID id,@Valid @RequestBody ShoppingChecklistService.CreateChecklist input) {
        return checklists.create(email(user),id,input);
    }
    @PostMapping("/{id}/checklist/items") public View change(Authentication user,@PathVariable UUID id,@Valid @RequestBody ShoppingChecklistService.Command input) {
        return checklists.change(email(user),id,input);
    }
    @PostMapping("/{id}/checklist/extras") public View extras(Authentication user,@PathVariable UUID id,@Valid @RequestBody ShoppingChecklistService.Extras input) {
        return checklists.addExtras(email(user),id,input);
    }
}
