CREATE TABLE login_days (
    owner varchar(254) NOT NULL REFERENCES pilot_owners(owner) ON DELETE CASCADE,
    login_date date NOT NULL,
    PRIMARY KEY (owner, login_date)
);

INSERT INTO login_days (owner, login_date)
SELECT o.owner, (e.occurred_at AT TIME ZONE COALESCE(p.time_zone, 'UTC'))::date
FROM auth_events e
JOIN pilot_owners o ON o.account_id = e.account_id
LEFT JOIN pilot_profiles p ON p.owner = o.owner
WHERE e.event = 'login'
ON CONFLICT DO NOTHING;
