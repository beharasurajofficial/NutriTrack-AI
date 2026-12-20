ALTER TABLE pilot_accounts ADD COLUMN username varchar(32);
UPDATE pilot_accounts SET username='nt_' || substr(replace(account_id::text,'-',''),1,29);
ALTER TABLE pilot_accounts ALTER COLUMN username SET NOT NULL;
ALTER TABLE pilot_accounts ADD CONSTRAINT pilot_accounts_username_format CHECK(username ~ '^[a-z0-9_]{3,32}$');
ALTER TABLE pilot_accounts ADD CONSTRAINT pilot_accounts_username_unique UNIQUE(username);
ALTER TABLE pilot_accounts ADD COLUMN registered_at timestamptz NOT NULL DEFAULT now();
