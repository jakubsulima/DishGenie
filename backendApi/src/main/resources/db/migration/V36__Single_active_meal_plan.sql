CREATE TABLE meal_plan_workspace (
    user_id BIGINT PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE,
    active_plan_id UUID REFERENCES meal_plan(id) ON DELETE SET NULL,
    preparing_plan_id UUID REFERENCES meal_plan(id) ON DELETE SET NULL
);
