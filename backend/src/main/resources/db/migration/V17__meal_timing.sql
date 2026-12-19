ALTER TABLE meals ADD COLUMN meal_type varchar(10) CHECK (meal_type IN ('BREAKFAST','LUNCH','DINNER','SNACK')), ADD COLUMN meal_time time, ADD COLUMN consumed_at timestamptz;
CREATE INDEX meals_owner_consumed_at ON meals(owner,consumed_at);
