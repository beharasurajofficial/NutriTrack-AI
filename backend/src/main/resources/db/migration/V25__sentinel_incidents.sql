CREATE TABLE sentinel_incidents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    code varchar(40) NOT NULL,
    opened_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    affected_count bigint NOT NULL CHECK (affected_count > 0),
    resolved_at timestamptz,
    alert_sent_at timestamptz,
    next_alert_at timestamptz NOT NULL DEFAULT now(),
    attempts integer NOT NULL DEFAULT 0,
    diagnosis_attempted_at timestamptz,
    diagnosis varchar(1000)
);
CREATE UNIQUE INDEX sentinel_open_incident ON sentinel_incidents(code) WHERE resolved_at IS NULL;
CREATE INDEX sentinel_pending_alert ON sentinel_incidents(next_alert_at) WHERE resolved_at IS NULL AND alert_sent_at IS NULL;
