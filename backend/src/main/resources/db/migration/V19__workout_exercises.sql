ALTER TABLE workouts ADD COLUMN start_time time,
    ADD COLUMN met numeric(4,2) CHECK (met BETWEEN 1 AND 25),
    ADD COLUMN net_kcal_estimate numeric(9,2) CHECK (net_kcal_estimate>=0);
CREATE TABLE workout_exercises (
    owner varchar(254) NOT NULL,
    workout_id uuid NOT NULL,
    position integer NOT NULL CHECK (position BETWEEN 0 AND 29),
    name varchar(100) NOT NULL CHECK (length(trim(name)) > 0),
    sets integer CHECK (sets BETWEEN 1 AND 200),
    reps integer CHECK (reps BETWEEN 1 AND 1000),
    load_kg numeric(7,2) CHECK (load_kg>=0),
    PRIMARY KEY(owner,workout_id,position),
    FOREIGN KEY(owner,workout_id) REFERENCES workouts(owner,id) ON DELETE CASCADE
);
