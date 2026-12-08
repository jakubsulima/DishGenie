package org.jakub.backendapi.entities;

import jakarta.persistence.*;
import java.util.UUID;

@Entity
@Table(name = "meal_plan_workspace")
public class MealPlanWorkspace {
    @Id private Long userId;
    private UUID activePlanId;
    private UUID preparingPlanId;
    public Long getUserId() { return userId; }
    public void setUserId(Long value) { userId = value; }
    public UUID getActivePlanId() { return activePlanId; }
    public void setActivePlanId(UUID value) { activePlanId = value; }
    public UUID getPreparingPlanId() { return preparingPlanId; }
    public void setPreparingPlanId(UUID value) { preparingPlanId = value; }
}
