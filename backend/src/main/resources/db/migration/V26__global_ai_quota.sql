CREATE TABLE global_analysis_usage (
    utc_day date PRIMARY KEY,
    attempts integer NOT NULL CHECK (attempts > 0)
);
INSERT INTO global_analysis_usage(utc_day, attempts)
SELECT utc_day, sum(attempts)::integer FROM analysis_usage
WHERE utc_day=(now() AT TIME ZONE 'UTC')::date
GROUP BY utc_day;
