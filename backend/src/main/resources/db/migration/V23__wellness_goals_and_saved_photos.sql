CREATE TABLE wellness_goals (
  owner varchar(254) PRIMARY KEY REFERENCES pilot_owners(owner) ON DELETE CASCADE,
  status varchar(12) NOT NULL CHECK(status IN ('COMPLETE','SKIPPED')),
  goal varchar(12) CHECK(goal IN ('LOSE','GAIN','MAINTAIN')),
  target_weight numeric(5,2) CHECK(target_weight>0),
  CHECK (status='SKIPPED' OR goal IS NOT NULL)
);
CREATE TABLE meal_photo_links (
  owner varchar(254) NOT NULL,
  meal_id uuid NOT NULL,
  job_id uuid NOT NULL,
  PRIMARY KEY(owner,meal_id),
  UNIQUE(owner,job_id),
  FOREIGN KEY(owner,meal_id) REFERENCES meals(owner,id) ON DELETE CASCADE,
  FOREIGN KEY(owner,job_id) REFERENCES analysis_jobs(owner,id) ON DELETE CASCADE
);
