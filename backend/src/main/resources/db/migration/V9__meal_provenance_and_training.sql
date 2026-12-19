ALTER TABLE meals
    ADD COLUMN source_kind varchar(12) CHECK (source_kind IN ('manual','mock','bedrock','barcode','catalog')),
    ADD COLUMN source_ref varchar(200),
    ADD COLUMN portion_grams numeric(7,2) CHECK (portion_grams > 0);
ALTER TABLE workouts
    ADD COLUMN sets integer CHECK (sets BETWEEN 1 AND 200),
    ADD COLUMN reps integer CHECK (reps BETWEEN 1 AND 1000),
    ADD COLUMN load_kg numeric(7,2) CHECK (load_kg >= 0);
