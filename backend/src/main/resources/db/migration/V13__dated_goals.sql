CREATE TABLE nutrition_goal_history (
    LIKE nutrition_goals INCLUDING DEFAULTS INCLUDING CONSTRAINTS,
    effective_date date NOT NULL,
    PRIMARY KEY(owner, effective_date)
);
INSERT INTO nutrition_goal_history SELECT g.*, DATE '0001-01-01' FROM nutrition_goals g;

CREATE TABLE calorie_target_history (
    owner varchar(254) NOT NULL,
    effective_date date NOT NULL,
    daily_kcal integer CHECK (daily_kcal BETWEEN 1 AND 10000),
    PRIMARY KEY(owner, effective_date)
);
INSERT INTO calorie_target_history SELECT owner, DATE '0001-01-01', daily_kcal FROM pilot_profiles;
