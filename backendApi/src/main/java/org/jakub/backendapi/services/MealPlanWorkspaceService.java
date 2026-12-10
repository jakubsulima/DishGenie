package org.jakub.backendapi.services;

import org.jakub.backendapi.dto.MealPlanDto.Document;
import org.jakub.backendapi.entities.MealPlan;
import org.jakub.backendapi.entities.MealPlanWorkspace;
import org.jakub.backendapi.entities.User;
import org.jakub.backendapi.repositories.*;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;
import java.time.*;
import java.util.*;
import static org.jakub.backendapi.services.WeekCycleSupport.*;

/** One authoritative active plan and at most one replacement; previous plans remain history. */
@Service
public class MealPlanWorkspaceService {
    public record Workspace(UUID activePlanId, UUID preparingPlanId) {}
    private final MealPlanWorkspaceRepository workspaces;
    private final MealPlanRepository plans;
    private final UserRepository users;
    private final ObjectMapper json;

    public MealPlanWorkspaceService(MealPlanWorkspaceRepository workspaces, MealPlanRepository plans, UserRepository users, ObjectMapper json) {
        this.workspaces = workspaces; this.plans = plans; this.users = users; this.json = json;
    }

    @Transactional
    public Workspace current(String email) {
        var owner = users.findByEmailForUpdate(email).orElseThrow();
        var workspace = load(owner);
        promote(workspace, email);
        return new Workspace(workspace.getActivePlanId(), workspace.getPreparingPlanId());
    }

    @Transactional
    public void begin(String email, UUID id) {
        var owner = users.findByEmailForUpdate(email).orElseThrow();
        var workspace = load(owner);
        promote(workspace, email);
        if (workspace.getPreparingPlanId() != null && !workspace.getPreparingPlanId().equals(id))
            throw conflict("Finish preparing your current meal plan before starting another.");
        workspace.setPreparingPlanId(id);
        workspaces.saveAndFlush(workspace);
    }

    @Transactional
    public void complete(String email, UUID id) {
        var owner = users.findByEmailForUpdate(email).orElseThrow();
        var workspace = load(owner);
        if (id.equals(workspace.getPreparingPlanId())) promote(workspace, email);
    }

    private MealPlanWorkspace load(User owner) {
        return workspaces.findById(owner.getId()).orElseGet(() -> {
            var workspace = new MealPlanWorkspace(); workspace.setUserId(owner.getId());
            var existing = plans.findByUserEmailOrderByCreatedAtDescIdDesc(owner.getEmail(), Pageable.unpaged());
            var today = LocalDate.now(ZoneId.of("Europe/Warsaw"));
            var ready = existing.stream().filter(this::ready).toList();
            var active = ready.stream().filter(p -> {
                var settings = document(p).settings();
                return !settings.startDate().isAfter(today) && settings.startDate().plusDays(settings.dayCount()).isAfter(today);
            }).findFirst().orElseGet(() -> ready.stream().filter(p -> !document(p).settings().startDate().isBefore(today))
                    .min(Comparator.comparing(p -> document(p).settings().startDate())).orElse(ready.isEmpty() ? null : ready.get(0)));
            workspace.setActivePlanId(active == null ? null : active.getId());
            // Existing unfinished plans remain recoverable, without making every old draft active.
            existing.stream().filter(p -> document(p).schemaVersion() >= 5 && !ready(p)).findFirst()
                    .ifPresent(p -> workspace.setPreparingPlanId(p.getId()));
            return workspaces.saveAndFlush(workspace);
        });
    }

    private void promote(MealPlanWorkspace workspace, String email) {
        if (workspace.getPreparingPlanId() == null) return;
        plans.findByIdAndUserEmail(workspace.getPreparingPlanId(), email).filter(this::ready).ifPresent(plan -> {
            workspace.setActivePlanId(plan.getId()); workspace.setPreparingPlanId(null); workspaces.saveAndFlush(workspace);
        });
    }
    private boolean ready(MealPlan plan) {
        var slots = document(plan).slots().stream().filter(slot -> !slot.skipped()).toList();
        return !slots.isEmpty() && slots.stream().allMatch(slot -> slot.recipe() != null
                && slot.generationStatus() != org.jakub.backendapi.dto.MealPlanDto.GenerationStatus.RUNNING);
    }
    private Document document(MealPlan plan) { return json.readValue(plan.getDocument(), Document.class); }
}
