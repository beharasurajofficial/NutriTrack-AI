ALTER TABLE pilot_accounts ADD COLUMN account_id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE;
-- Existing invited participants keep access. Recovery still requires mailbox control.
ALTER TABLE pilot_accounts ADD COLUMN verified boolean NOT NULL DEFAULT true;
ALTER TABLE pilot_accounts ALTER COLUMN verified SET DEFAULT false;

CREATE TABLE auth_sessions (
    id uuid PRIMARY KEY,
    owner varchar(254) NOT NULL,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_owner ON auth_sessions(owner);
CREATE INDEX auth_expiry ON auth_sessions(expires_at);

CREATE TABLE refresh_tokens (
    digest char(64) PRIMARY KEY,
    session_id uuid NOT NULL REFERENCES auth_sessions ON DELETE CASCADE,
    spent boolean NOT NULL DEFAULT false
);
CREATE INDEX refresh_session ON refresh_tokens(session_id);

CREATE TABLE auth_links (
    digest char(64) PRIMARY KEY,
    email varchar(254) NOT NULL REFERENCES pilot_accounts(email) ON DELETE CASCADE,
    purpose text NOT NULL CHECK (purpose IN ('verify','reset')),
    expires_at timestamptz NOT NULL,
    UNIQUE(email, purpose)
);

CREATE TABLE auth_limits (
    digest char(64) PRIMARY KEY,
    hits integer NOT NULL,
    until_at timestamptz NOT NULL
);
CREATE INDEX limit_expiry ON auth_limits(until_at);

CREATE TABLE auth_events (
    occurred_at timestamptz NOT NULL DEFAULT now(),
    account_id uuid REFERENCES pilot_accounts(account_id) ON DELETE SET NULL,
    event text NOT NULL
);
