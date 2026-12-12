package ai.nutritrack;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.security.Principal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class FitnessController {
    private final JdbcClient database;

    FitnessController(JdbcClient database) {
        this.database = database;
    }

    @GetMapping("/workouts")
    List<Workout> workouts(Principal principal, @RequestParam LocalDate date) {
        return database.sql("""
            SELECT id, log_date AS date, activity, minutes FROM workouts
            WHERE owner = :owner AND log_date = :date ORDER BY created_at, id
            """).param("owner", principal.getName()).param("date", date).query(Workout.class).list();
    }

    @PostMapping("/workouts")
    Workout addWorkout(Principal principal, @Valid @RequestBody Workout workout) {
        return database.sql("""
            INSERT INTO workouts (owner, id, log_date, activity, minutes)
            VALUES (:owner, :id, :date, :activity, :minutes)
            ON CONFLICT (owner, id) DO UPDATE SET id = workouts.id
            WHERE workouts.log_date = excluded.log_date AND workouts.activity = excluded.activity
              AND workouts.minutes = excluded.minutes
            RETURNING id, log_date AS date, activity, minutes
            """).param("owner", principal.getName()).param("id", workout.id()).param("date", workout.date())
            .param("activity", workout.activity().strip()).param("minutes", workout.minutes())
            .query(Workout.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
    }

    @DeleteMapping("/workouts/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteWorkout(Principal principal, @PathVariable UUID id) {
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

    record Workout(@NotNull UUID id, @NotNull LocalDate date, @NotBlank @Size(max = 100) String activity,
                   @NotNull @Min(1) @Max(1440) Integer minutes) {}

    record Weight(@NotNull UUID id, @NotNull LocalDate date,
                  @NotNull @DecimalMin("0.01") @DecimalMax("999") @Digits(integer = 3, fraction = 2) BigDecimal kg) {}

    record WeightPoint(LocalDate date, BigDecimal kg) {}
}
