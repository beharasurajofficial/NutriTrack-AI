CREATE TABLE health_profiles (
    owner varchar(254) PRIMARY KEY REFERENCES pilot_owners(owner) ON DELETE CASCADE,
    height_cm integer CHECK (height_cm BETWEEN 100 AND 250),
    age integer CHECK (age BETWEEN 1 AND 120),
    equation varchar(6) CHECK (equation IN ('MALE','FEMALE')),
    activity_factor numeric(3,2) CHECK (activity_factor IN (1.20,1.38,1.55,1.73,1.90)),
    blood_group varchar(3) CHECK (blood_group IN ('A+','A-','B+','B-','AB+','AB-','O+','O-')),
    allergies varchar(500),
    medical_conditions varchar(1000),
    dietary_preferences varchar(500)
);

CREATE TABLE profile_avatars (
    owner varchar(254) PRIMARY KEY REFERENCES pilot_owners(owner) ON DELETE CASCADE,
    preset varchar(16) CHECK (preset IN ('leaf','sun','mountain','ocean')),
    photo bytea CHECK (octet_length(photo) <= 262144),
    version uuid NOT NULL DEFAULT gen_random_uuid(),
    CHECK ((preset IS NULL) <> (photo IS NULL))
);
