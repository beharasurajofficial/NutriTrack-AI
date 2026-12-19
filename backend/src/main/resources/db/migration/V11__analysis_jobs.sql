CREATE TABLE analysis_jobs (
    owner varchar(254) NOT NULL,
    id uuid NOT NULL,
    state varchar(12) NOT NULL DEFAULT 'QUEUED' CHECK (state IN ('QUEUED','RUNNING','READY','FAILED')),
    description varchar(500),
    photo bytea CHECK (octet_length(photo) <= 8388608),
    digest char(64) NOT NULL,
    draft jsonb,
    error varchar(32),
    created_at timestamptz NOT NULL DEFAULT now(),
    started_at timestamptz,
    expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours',
    PRIMARY KEY(owner,id)
);
CREATE INDEX analysis_pending ON analysis_jobs(created_at) WHERE state='QUEUED';
CREATE INDEX analysis_expiry ON analysis_jobs(expires_at);
