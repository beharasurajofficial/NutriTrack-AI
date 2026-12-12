ALTER TABLE meals
    ADD COLUMN protein_g numeric(7,2) CHECK (protein_g >= 0),
    ADD COLUMN carbs_g numeric(7,2) CHECK (carbs_g >= 0),
    ADD COLUMN fat_g numeric(7,2) CHECK (fat_g >= 0);

CREATE TABLE nutrition_goals (
    owner varchar(254) PRIMARY KEY,
    maintenance_kcal integer CHECK (maintenance_kcal BETWEEN 1 AND 10000),
    height_cm integer CHECK (height_cm BETWEEN 100 AND 250),
    age integer CHECK (age BETWEEN 19 AND 78),
    equation varchar(6) CHECK (equation IN ('FEMALE', 'MALE')),
    activity_factor numeric(3,2) CHECK (activity_factor IN (1.20, 1.38, 1.55, 1.73, 1.90)),
    protein_target_g integer CHECK (protein_target_g BETWEEN 0 AND 1000),
    fat_target_g integer CHECK (fat_target_g BETWEEN 0 AND 1000),
    CHECK (
        (height_cm IS NULL AND age IS NULL AND equation IS NULL AND activity_factor IS NULL)
        OR (maintenance_kcal IS NULL AND height_cm IS NOT NULL AND age IS NOT NULL
            AND equation IS NOT NULL AND activity_factor IS NOT NULL)
    )
);
