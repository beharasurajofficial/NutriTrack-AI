CREATE TABLE assistant_history (
    owner varchar(254) NOT NULL REFERENCES pilot_owners(owner) ON DELETE CASCADE,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    mode varchar(12) NOT NULL CHECK (mode IN ('NUTRITION','FITNESS')),
    log_date date NOT NULL,
    question varchar(500) NOT NULL,
    answer varchar(2400) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(owner,id)
);
CREATE INDEX assistant_history_recent ON assistant_history(owner,mode,created_at DESC,id DESC);
