CREATE TABLE meals (
    owner varchar(254) NOT NULL,
    id uuid NOT NULL,
    meal_date date NOT NULL,
    name varchar(120) NOT NULL CHECK (length(trim(name)) > 0),
    kcal numeric(7,2) NOT NULL CHECK (kcal >= 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner, id)
);
CREATE INDEX meals_owner_date_created_idx ON meals (owner, meal_date, created_at);
