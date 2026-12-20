package ai.nutritrack;

import jakarta.validation.Valid;
import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.security.Principal;
import java.time.LocalDate;
import java.util.List;
import java.util.Locale;
import java.math.RoundingMode;
import java.util.Objects;
import org.springframework.transaction.annotation.Transactional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class FitnessController {
    private final JdbcClient database;
    private final NutritionController nutrition;

    FitnessController(JdbcClient database, NutritionController nutrition) {
        this.database = database;
        this.nutrition = nutrition;
    }

    @GetMapping("/workouts")
    @Transactional(readOnly=true)
    List<Workout> workouts(Principal principal, @RequestParam LocalDate date) {
        return database.sql("""
            SELECT id, log_date AS date, activity, minutes, sets, reps, load_kg, start_time, met, net_kcal_estimate FROM workouts
            WHERE owner = :owner AND log_date = :date ORDER BY created_at, id
            """).param("owner", principal.getName()).param("date", date).query(WorkoutRow.class).list().stream().map(row -> withExercises(principal.getName(), row)).toList();
    }

    @PostMapping("/workouts")
    @Transactional
    Workout addWorkout(Principal principal, @Valid @RequestBody Workout workout) {
        String owner = principal.getName();
        lockWorkout(owner, workout.id());
        List<Exercise> exercises = workout.exercises() == null ? null : workout.exercises().stream().map(Exercise::canonical).toList();
        boolean exists = database.sql("SELECT EXISTS(SELECT 1 FROM workouts WHERE owner=:owner AND id=:id)")
            .param("owner",owner).param("id",workout.id()).query(Boolean.class).single();
        if (exists && !Objects.equals(exercises(owner,workout.id()),exercises))
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        WorkoutRow saved = database.sql("""
            INSERT INTO workouts (owner, id, log_date, activity, minutes, sets, reps, load_kg, start_time, met, net_kcal_estimate)
            VALUES (:owner, :id, :date, :activity, :minutes, :sets, :reps, :load,:start,:met,:net)
            ON CONFLICT (owner, id) DO UPDATE SET id = workouts.id
            WHERE workouts.log_date = excluded.log_date AND workouts.activity = excluded.activity
              AND workouts.minutes = excluded.minutes
              AND workouts.sets IS NOT DISTINCT FROM excluded.sets AND workouts.reps IS NOT DISTINCT FROM excluded.reps
              AND workouts.load_kg IS NOT DISTINCT FROM excluded.load_kg
                AND workouts.start_time IS NOT DISTINCT FROM excluded.start_time
                AND workouts.met IS NOT DISTINCT FROM excluded.met
            RETURNING id, log_date AS date, activity, minutes, sets, reps, load_kg, start_time, met, net_kcal_estimate
            """).param("owner", principal.getName()).param("id", workout.id()).param("date", workout.date())
            .param("activity", workout.activity().strip()).param("minutes", workout.minutes())
            .param("sets", workout.sets(), java.sql.Types.INTEGER).param("reps", workout.reps(), java.sql.Types.INTEGER)
            .param("load", workout.loadKg(), java.sql.Types.NUMERIC)
            .param("start",workout.startTime(),java.sql.Types.TIME).param("met",workout.met(),java.sql.Types.NUMERIC)
            .param("net",nutrition.netWorkout(principal,workout.date(),workout.minutes(),workout.met()),java.sql.Types.NUMERIC)
            .query(WorkoutRow.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
        if (!exists && exercises != null) {
            for (int i=0;i<exercises.size();i++) {
                Exercise exercise=exercises.get(i);
                database.sql("INSERT INTO workout_exercises VALUES (:owner,:id,:position,:name,:sets,:reps,:load)")
                    .param("owner",owner).param("id",workout.id()).param("position",i).param("name",exercise.name())
                    .param("sets",exercise.sets(),java.sql.Types.INTEGER).param("reps",exercise.reps(),java.sql.Types.INTEGER)
                    .param("load",exercise.loadKg(),java.sql.Types.NUMERIC).update();
            }
        }
        return withExercises(owner,saved);
    }

    private void lockWorkout(String owner,UUID id) {
        database.sql("SELECT pg_advisory_xact_lock(hashtextextended(:key,0))").param("key","workout|"+owner+"|"+id).query().singleRow();
    }
    private List<Exercise> exercises(String owner,UUID id) {
        List<Exercise> rows=database.sql("SELECT name,sets,reps,load_kg FROM workout_exercises WHERE owner=:owner AND workout_id=:id ORDER BY position")
            .param("owner",owner).param("id",id).query(Exercise.class).list();
        return rows.isEmpty()?null:rows.stream().map(Exercise::canonical).toList();
    }
    private Workout withExercises(String owner,WorkoutRow row) {
        BigDecimal estimatedMet = row.met() != null ? row.met() : activityMet(row.activity());
        BigDecimal activeKcal = weightFor(owner, row.date()).map(kg -> activeCalories(estimatedMet, kg, row.minutes())).orElse(null);
        return new Workout(row.id(),row.date(),row.activity(),row.minutes(),row.sets(),row.reps(),row.loadKg(),
            row.startTime(),row.met(),row.netKcalEstimate(),exercises(owner,row.id()), estimatedMet, activeKcal);
    }

    private java.util.Optional<BigDecimal> weightFor(String owner, LocalDate date) {
        return database.sql("""
            SELECT kg FROM weight_logs WHERE owner=:owner AND log_date<=:date
            ORDER BY log_date DESC,created_at DESC,id DESC LIMIT 1
            """).param("owner", owner).param("date", date).query(BigDecimal.class).optional();
    }

    // Representative activity intensities from the 2024 Adult Compendium.
    static BigDecimal activityMet(String activity) {
        String name = activity.toLowerCase(Locale.ROOT);
        if (name.contains("brisk") && name.contains("walk")) return new BigDecimal("4.8");
        if (name.contains("walk")) return new BigDecimal("3.8");
        if (name.contains("run") || name.contains("jog")) return new BigDecimal("7.5");
        if (name.contains("cycl") || name.contains("bik")) return new BigDecimal("6.8");
        if (name.contains("swim")) return new BigDecimal("6");
        if (name.contains("yoga") || name.contains("stretch")) return new BigDecimal("2.3");
        if (name.contains("dance")) return new BigDecimal("4.8");
        return new BigDecimal("3.5");
    }

    static BigDecimal activeCalories(BigDecimal met, BigDecimal kg, int minutes) {
        return met.subtract(BigDecimal.ONE).multiply(new BigDecimal("3.5")).multiply(kg)
            .multiply(BigDecimal.valueOf(minutes)).divide(BigDecimal.valueOf(200), 2, RoundingMode.HALF_UP);
    }

    @GetMapping("/workouts/estimate")
    java.util.Map<String, Object> estimate(Principal principal, @RequestParam LocalDate date,
            @RequestParam String activity, @RequestParam int minutes, @RequestParam(required=false) BigDecimal met) {
        if (activity.isBlank() || activity.length()>100 || minutes<1 || minutes>1440
            || (met != null && (met.compareTo(BigDecimal.ONE)<0 || met.compareTo(BigDecimal.valueOf(25))>0)))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        BigDecimal intensity = met != null ? met : activityMet(activity);
        var result = new java.util.LinkedHashMap<String, Object>();
        result.put("estimatedMet", intensity);
        result.put("activeKcalEstimate", weightFor(principal.getName(), date).map(kg -> activeCalories(intensity, kg, minutes)).orElse(null));
        return result;
    }

    @DeleteMapping("/workouts/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void deleteWorkout(Principal principal, @PathVariable UUID id) {
        lockWorkout(principal.getName(),id);
        checkDeleted(database.sql("DELETE FROM workouts WHERE owner = :owner AND id = :id")
            .param("owner", principal.getName()).param("id", id).update());
    }

    @GetMapping("/weights")
    List<Weight> weights(Principal principal, @RequestParam LocalDate date) {
        return database.sql("""
            SELECT id, log_date AS date, kg FROM weight_logs
            WHERE owner = :owner AND log_date = :date ORDER BY created_at, id
            """).param("owner", principal.getName()).param("date", date).query(Weight.class).list();
    }

    @GetMapping("/weights/trend")
    List<WeightPoint> weightTrend(Principal principal, @RequestParam LocalDate date) {
        return database.sql("""
            SELECT DISTINCT ON (log_date) log_date AS date, kg FROM weight_logs
            WHERE owner = :owner AND log_date BETWEEN :start AND :end
            ORDER BY log_date, created_at DESC, id DESC
            """).param("owner", principal.getName()).param("start", date.minusDays(29))
            .param("end", date).query(WeightPoint.class).list();
    }

    @PostMapping("/weights")
    Weight addWeight(Principal principal, @Valid @RequestBody Weight weight) {
        return database.sql("""
            INSERT INTO weight_logs (owner, id, log_date, kg)
            VALUES (:owner, :id, :date, :kg)
            ON CONFLICT (owner, id) DO UPDATE SET id = weight_logs.id
            WHERE weight_logs.log_date = excluded.log_date AND weight_logs.kg = excluded.kg
            RETURNING id, log_date AS date, kg
            """).param("owner", principal.getName()).param("id", weight.id()).param("date", weight.date())
            .param("kg", weight.kg()).query(Weight.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
    }

    @DeleteMapping("/weights/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteWeight(Principal principal, @PathVariable UUID id) {
        checkDeleted(database.sql("DELETE FROM weight_logs WHERE owner = :owner AND id = :id")
            .param("owner", principal.getName()).param("id", id).update());
    }

    private static void checkDeleted(int count) {
        if (count == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    record Workout(@NotNull UUID id, @NotNull LocalDate date, @NotBlank @Size(max = 100) String activity,
                   @NotNull @Min(1) @Max(1440) Integer minutes, @Min(1) @Max(200) Integer sets,
                   @Min(1) @Max(1000) Integer reps, @DecimalMin("0") @Digits(integer=5,fraction=2) BigDecimal loadKg,
                   java.time.LocalTime startTime, @DecimalMin("1") @DecimalMax("25") @Digits(integer=2,fraction=2) BigDecimal met,
                   @com.fasterxml.jackson.annotation.JsonProperty(access=com.fasterxml.jackson.annotation.JsonProperty.Access.READ_ONLY) BigDecimal netKcalEstimate,
                   @Size(min=1,max=30) List<@NotNull @Valid Exercise> exercises,
                   @com.fasterxml.jackson.annotation.JsonProperty(access=com.fasterxml.jackson.annotation.JsonProperty.Access.READ_ONLY) BigDecimal estimatedMet,
                   @com.fasterxml.jackson.annotation.JsonProperty(access=com.fasterxml.jackson.annotation.JsonProperty.Access.READ_ONLY) BigDecimal activeKcalEstimate) {}

    record WorkoutRow(UUID id, LocalDate date, String activity, Integer minutes,Integer sets,Integer reps,BigDecimal loadKg,
                      java.time.LocalTime startTime,BigDecimal met,BigDecimal netKcalEstimate) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    record Exercise(@NotBlank @Size(max=100) String name,@Min(1) @Max(200) Integer sets,
                    @Min(1) @Max(1000) Integer reps,@DecimalMin("0") @Digits(integer=5,fraction=2) BigDecimal loadKg) {
        Exercise canonical() {
            return new Exercise(name.strip(),sets,reps,loadKg==null?null:loadKg.stripTrailingZeros());
        }
    }

    record Weight(@NotNull UUID id, @NotNull LocalDate date,
                  @NotNull @DecimalMin("0.01") @DecimalMax("999") @Digits(integer = 3, fraction = 2) BigDecimal kg) {}

    record WeightPoint(LocalDate date, BigDecimal kg) {}
}
