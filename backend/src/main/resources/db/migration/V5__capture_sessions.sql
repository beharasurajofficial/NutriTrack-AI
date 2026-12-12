CREATE TABLE capture_sessions (
    id uuid PRIMARY KEY,
    owner varchar(254) NOT NULL,
    token_hash varchar(64) UNIQUE,
    grant_hash varchar(64) UNIQUE,
    expires_at timestamptz NOT NULL,
    state varchar(12) NOT NULL CHECK (state IN ('CREATED', 'REDEEMED', 'ANALYZING', 'READY', 'FAILED', 'CANCELLED')),
    draft_name varchar(120),
    draft_kcal numeric(7,2),
    draft_notes varchar(300),
    draft_source varchar(12)
);
CREATE INDEX capture_sessions_owner_idx ON capture_sessions (owner, expires_at);
CREATE INDEX capture_sessions_expiry_idx ON capture_sessions (expires_at);
