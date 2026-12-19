CREATE TABLE pilot_owners (
    owner varchar(254) PRIMARY KEY,
    account_id uuid NOT NULL UNIQUE
);
INSERT INTO pilot_owners SELECT email, account_id FROM pilot_accounts;
INSERT INTO pilot_owners(owner, account_id)
SELECT owner, gen_random_uuid() FROM (
    SELECT owner FROM pilot_profiles
    UNION
    SELECT owner FROM nutrition_goals
    UNION
    SELECT owner FROM nutrition_goal_history
    UNION
    SELECT owner FROM calorie_target_history
    UNION
    SELECT owner FROM analysis_usage
    UNION
    SELECT owner FROM analysis_jobs
    UNION
    SELECT owner FROM capture_sessions
    UNION
    SELECT owner FROM meals
    UNION
    SELECT owner FROM workouts
    UNION
    SELECT owner FROM weight_logs
    UNION
    SELECT owner FROM activity_logs
    UNION
    SELECT owner FROM auth_sessions
) existing_owners
ON CONFLICT (owner) DO NOTHING;
ALTER TABLE pilot_accounts ADD CONSTRAINT pilot_accounts_owner_fk
    FOREIGN KEY(email) REFERENCES pilot_owners(owner) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE pilot_profiles ADD CONSTRAINT pilot_profiles_owner_fk FOREIGN KEY(owner) REFERENCES pilot_owners(owner) ON DELETE CASCADE;
ALTER TABLE nutrition_goals ADD CONSTRAINT nutrition_goals_owner_fk FOREIGN KEY(owner) REFERENCES pilot_owners(owner) ON DELETE CASCADE;
ALTER TABLE nutrition_goal_history ADD CONSTRAINT nutrition_goal_history_owner_fk FOREIGN KEY(owner) REFERENCES pilot_owners(owner) ON DELETE CASCADE;
ALTER TABLE calorie_target_history ADD CONSTRAINT calorie_target_history_owner_fk FOREIGN KEY(owner) REFERENCES pilot_owners(owner) ON DELETE CASCADE;
ALTER TABLE analysis_usage ADD CONSTRAINT analysis_usage_owner_fk FOREIGN KEY(owner) REFERENCES pilot_owners(owner) ON DELETE CASCADE;
ALTER TABLE analysis_jobs ADD CONSTRAINT analysis_jobs_owner_fk FOREIGN KEY(owner) REFERENCES pilot_owners(owner) ON DELETE CASCADE;
ALTER TABLE capture_sessions ADD CONSTRAINT capture_sessions_owner_fk FOREIGN KEY(owner) REFERENCES pilot_owners(owner) ON DELETE CASCADE;
ALTER TABLE meals ADD CONSTRAINT meals_owner_fk FOREIGN KEY(owner) REFERENCES pilot_owners(owner) ON DELETE CASCADE;
ALTER TABLE workouts ADD CONSTRAINT workouts_owner_fk FOREIGN KEY(owner) REFERENCES pilot_owners(owner) ON DELETE CASCADE;
ALTER TABLE weight_logs ADD CONSTRAINT weight_logs_owner_fk FOREIGN KEY(owner) REFERENCES pilot_owners(owner) ON DELETE CASCADE;
ALTER TABLE activity_logs ADD CONSTRAINT activity_logs_owner_fk FOREIGN KEY(owner) REFERENCES pilot_owners(owner) ON DELETE CASCADE;
ALTER TABLE auth_sessions ADD CONSTRAINT auth_sessions_owner_fk FOREIGN KEY(owner) REFERENCES pilot_owners(owner) ON DELETE CASCADE;
