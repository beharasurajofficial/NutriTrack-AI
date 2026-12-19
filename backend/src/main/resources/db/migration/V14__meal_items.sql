CREATE TABLE meal_items (
    owner varchar(254) NOT NULL,
    meal_id uuid NOT NULL,
    position integer NOT NULL CHECK (position BETWEEN 0 AND 19),
    name varchar(120) NOT NULL CHECK (length(trim(name)) > 0),
    grams numeric(7,2) CHECK (grams > 0),
    kcal numeric(7,2) NOT NULL CHECK (kcal >= 0),
    protein_g numeric(7,2) CHECK (protein_g >= 0),
    carbs_g numeric(7,2) CHECK (carbs_g >= 0),
    fat_g numeric(7,2) CHECK (fat_g >= 0),
    source_kind varchar(12),
    source_ref varchar(200),
    PRIMARY KEY(owner, meal_id, position),
    FOREIGN KEY(owner, meal_id) REFERENCES meals(owner,id) ON DELETE CASCADE
);
