CREATE TABLE pilot_accounts (
    email varchar(254) PRIMARY KEY,
    password_hash varchar(100) NOT NULL
);
CREATE TABLE pilot_invites (
    token_hash varchar(64) PRIMARY KEY,
    expires_at timestamptz NOT NULL
);
CREATE TABLE pilot_profiles (
    owner varchar(254) PRIMARY KEY,
    display_name varchar(80) NOT NULL,
    time_zone varchar(80) NOT NULL,
    daily_kcal integer CHECK (daily_kcal BETWEEN 1 AND 10000)
);
