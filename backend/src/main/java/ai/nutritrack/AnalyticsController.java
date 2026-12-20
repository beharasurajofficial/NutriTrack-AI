package ai.nutritrack;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.security.Principal;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/analytics")
class AnalyticsController {
    private final JdbcClient db;

    AnalyticsController(JdbcClient db) { this.db = db; }

    @GetMapping
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    Report report(Principal principal, @RequestParam LocalDate start, @RequestParam LocalDate end) {
        long days = ChronoUnit.DAYS.between(start, end) + 1;
        if (days < 1 || days > 366) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a range of 1 to 366 days");
        String owner = principal.getName();
        var meals = db.sql("""
            SELECT meal_date AS date, count(*) AS meals, sum(kcal) AS kcal
            FROM meals WHERE owner = :owner AND meal_date BETWEEN :start AND :end
            GROUP BY meal_date ORDER BY meal_date
            """).param("owner", owner).param("start", start).param("end", end).query(Intake.class).list();
        var weights = db.sql("""
            SELECT DISTINCT ON (log_date) log_date AS date, kg FROM weight_logs
            WHERE owner = :owner AND log_date BETWEEN :start AND :end
            ORDER BY log_date, created_at DESC, id DESC
            """).param("owner", owner).param("start", start).param("end", end).query(Weight.class).list();
        long minutes = db.sql("""
            SELECT coalesce(sum(minutes), 0) FROM workouts
            WHERE owner = :owner AND log_date BETWEEN :start AND :end
            """).param("owner", owner).param("start", start).param("end", end).query(Long.class).single();
        BigDecimal average = meals.isEmpty() ? null : meals.stream().map(Intake::kcal).reduce(BigDecimal.ZERO, BigDecimal::add)
            .divide(BigDecimal.valueOf(meals.size()), 2, RoundingMode.HALF_UP);
        var workouts = db.sql("""
            SELECT w.log_date AS date,w.activity,w.minutes,w.met,b.kg
            FROM workouts w LEFT JOIN LATERAL (
                SELECT kg FROM weight_logs WHERE owner=w.owner AND log_date<=w.log_date
                ORDER BY log_date DESC,created_at DESC,id DESC LIMIT 1
            ) b ON true WHERE w.owner=:owner AND w.log_date BETWEEN :start AND :end
            ORDER BY w.log_date
            """).param("owner",owner).param("start",start).param("end",end).query(WorkoutEstimate.class).list();
        var daily = new java.util.TreeMap<LocalDate,WorkoutDay>();
        for (var workout : workouts) {
            BigDecimal met = workout.met()==null ? FitnessController.activityMet(workout.activity()) : workout.met();
            BigDecimal calories = workout.kg()==null ? null : FitnessController.activeCalories(met,workout.kg(),workout.minutes());
            daily.merge(workout.date(),new WorkoutDay(workout.date(),1,workout.minutes(),calories),
                (a,b) -> new WorkoutDay(a.date(),a.workouts()+b.workouts(),a.minutes()+b.minutes(),
                    a.activeKcal()==null || b.activeKcal()==null ? null : a.activeKcal().add(b.activeKcal())));
        }
        return new Report(start, end, days, meals.size(), average, minutes, meals, weights, List.copyOf(daily.values()));
    }

    record Intake(LocalDate date, long meals, BigDecimal kcal) {}
    record Weight(LocalDate date, BigDecimal kg) {}
    record WorkoutEstimate(LocalDate date,String activity,int minutes,BigDecimal met,BigDecimal kg) {}
    record WorkoutDay(LocalDate date,int workouts,int minutes,BigDecimal activeKcal) {}
    record Report(LocalDate start, LocalDate end, long days, int loggedDays, BigDecimal averageLoggedKcal,
                  long workoutMinutes, List<Intake> intake, List<Weight> weights, List<WorkoutDay> workoutDays) {}
}
