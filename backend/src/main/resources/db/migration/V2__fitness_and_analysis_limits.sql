CREATE TABLE workouts (
    owner varchar(254) NOT NULL,
    id uuid NOT NULL,
    log_date date NOT NULL,
    activity varchar(100) NOT NULL CHECK (length(trim(activity)) > 0),
    minutes integer NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner, id)
);
CREATE INDEX workouts_owner_date_idx ON workouts (owner, log_date, created_at);

CREATE TABLE weight_logs (
    owner varchar(254) NOT NULL,
    id uuid NOT NULL,
    log_date date NOT NULL,
    kg numeric(5,2) NOT NULL CHECK (kg > 0 AND kg <= 999),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (owner, id)
);
CREATE INDEX weight_owner_date_idx ON weight_logs (owner, log_date, created_at);

CREATE TABLE analysis_usage (
    owner varchar(254) NOT NULL,
    utc_day date NOT NULL,
    attempts integer NOT NULL CHECK (attempts > 0),
    PRIMARY KEY (owner, utc_day)
);
