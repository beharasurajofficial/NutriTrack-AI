CREATE TABLE activity_logs (
    owner varchar(254) NOT NULL,
    id uuid NOT NULL,
    log_date date NOT NULL,
    kind varchar(12) NOT NULL CHECK (kind IN ('SLEEP','WALKING','WORKOUT','STEPS')),
    start_minute integer,
    duration_minutes integer,
    met numeric(4,2),
    steps integer,
    PRIMARY KEY (owner, id),
    CHECK ((kind = 'STEPS' AND steps IS NOT NULL AND steps BETWEEN 0 AND 100000 AND start_minute IS NULL
        AND duration_minutes IS NULL AND met IS NULL)
        OR (kind <> 'STEPS' AND steps IS NULL AND start_minute IS NOT NULL AND start_minute BETWEEN 0 AND 1439
        AND duration_minutes IS NOT NULL AND duration_minutes BETWEEN 1 AND 1440 AND start_minute + duration_minutes <= 1440
        AND ((kind = 'SLEEP' AND met IS NULL) OR (kind <> 'SLEEP' AND met IS NOT NULL AND met BETWEEN 1 AND 25))))
);
CREATE INDEX activity_owner_day ON activity_logs(owner, log_date);
CREATE UNIQUE INDEX activity_one_step_count ON activity_logs(owner, log_date) WHERE kind = 'STEPS';
ALTER TABLE nutrition_goals ADD COLUMN component_mode boolean NOT NULL DEFAULT false;
