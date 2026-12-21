package ai.nutritrack;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.security.Principal;
import java.sql.Types;
import java.time.LocalDate;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class NutritionController {
    private final JdbcClient database;

    NutritionController(JdbcClient database) {
        this.database = database;
    }

    @GetMapping("/goals")
    Goals goals(Principal principal, @RequestParam(required=false) LocalDate date) {
        LocalDate effective = date == null ? LocalDate.now() : date;
        return database.sql("""
            SELECT maintenance_kcal, height_cm, age, equation, activity_factor, protein_target_g, fat_target_g, component_mode
            FROM nutrition_goal_history WHERE owner = :owner AND effective_date <= :date ORDER BY effective_date DESC LIMIT 1
            """).param("owner", principal.getName()).param("date", effective).query(Goals.class).optional()
            .orElse(new Goals(null, null, null, null, null, null, null, false));
    }

    @PutMapping("/goals")
    @Transactional
    Goals saveGoals(Principal principal, @Valid @RequestBody Goals input, @RequestParam(required=false) LocalDate date) {
        if (!input.validMode()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose one expenditure method");
        }
        database.sql("""
            INSERT INTO nutrition_goal_history (owner, effective_date, maintenance_kcal, height_cm, age, equation, activity_factor,
                protein_target_g, fat_target_g, component_mode)
            VALUES (:owner, :effective, :maintenance, :height, :age, :equation, :factor, :protein, :fat, :component)
            ON CONFLICT (owner, effective_date) DO UPDATE SET maintenance_kcal = excluded.maintenance_kcal,
                height_cm = excluded.height_cm, age = excluded.age, equation = excluded.equation,
                activity_factor = excluded.activity_factor, protein_target_g = excluded.protein_target_g,
                fat_target_g = excluded.fat_target_g, component_mode = excluded.component_mode
            """).param("owner", principal.getName()).param("effective", date == null ? LocalDate.of(1,1,1) : date).param("maintenance", input.maintenanceKcal(), Types.INTEGER)
            .param("height", input.heightCm(), Types.INTEGER).param("age", input.age(), Types.INTEGER)
            .param("equation", input.equation(), Types.VARCHAR).param("factor", input.activityFactor(), Types.NUMERIC)
            .param("protein", input.proteinTargetG(), Types.INTEGER).param("fat", input.fatTargetG(), Types.INTEGER)
            .param("component", Boolean.TRUE.equals(input.componentMode())).update();
        return input;
    }

    @GetMapping("/dashboard")
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    Dashboard dashboard(Principal principal, @RequestParam LocalDate date) {
        String owner = principal.getName();
        Goals goals = effectiveGoals(principal, date);
        List<DayTotal> history = database.sql("""
            SELECT meal_date AS date, count(*) AS meals, sum(kcal) AS kcal,
                sum(protein_g) AS protein_g, sum(carbs_g) AS carbs_g, sum(fat_g) AS fat_g,
                count(*) FILTER (WHERE protein_g IS NULL OR carbs_g IS NULL OR fat_g IS NULL) AS incomplete
            FROM meals WHERE owner = :owner AND meal_date BETWEEN :start AND :date
            GROUP BY meal_date ORDER BY meal_date DESC
            """).param("owner", owner).param("start", date.minusDays(6)).param("date", date).query(DayTotal.class).list();
        DayTotal day = history.stream().filter(point -> point.date().equals(date)).findFirst()
            .orElse(new DayTotal(date, 0, BigDecimal.ZERO, null, null, null, 0));
        Integer target = database.sql("""
            SELECT daily_kcal FROM calorie_target_history
            WHERE owner=:owner AND effective_date<=:date ORDER BY effective_date DESC LIMIT 1
            """).param("owner", owner).param("date", date)
            .query((row, index) -> java.util.Optional.ofNullable(row.getObject("daily_kcal", Integer.class)))
            .optional().flatMap(value -> value).orElse(null);
        BigDecimal latestWeight = database.sql("""
            SELECT kg FROM weight_logs WHERE owner=:owner AND log_date<=:date
            ORDER BY log_date DESC,created_at DESC,id DESC LIMIT 1
            """).param("owner",owner).param("date",date).query(BigDecimal.class).optional().orElse(null);
        BigDecimal expenditure = estimateExpenditure(goals, owner, date, day.kcal());
        int goalAdjustment = target == null ? WellnessGoalController.adjustment(WellnessGoalController.get(database,owner),latestWeight,goals.heightCm(),expenditure) : 0;
        if (target == null && expenditure != null && expenditure.signum()>0) target = expenditure.setScale(0,RoundingMode.HALF_UP).intValue() + goalAdjustment;
        BigDecimal remaining = target == null ? null : BigDecimal.valueOf(target).subtract(day.kcal());
        BigDecimal balance = expenditure == null || day.meals() == 0 ? null : day.kcal().subtract(expenditure);
        Integer protein = goals.proteinTargetG();
        Integer fat = goals.fatTargetG();
        if (target != null && protein == null && fat == null) {
            protein = BigDecimal.valueOf(target).multiply(new BigDecimal("0.25")).divide(BigDecimal.valueOf(4),0,RoundingMode.HALF_UP).intValue();
            fat = BigDecimal.valueOf(target).multiply(new BigDecimal("0.25")).divide(BigDecimal.valueOf(9),0,RoundingMode.HALF_UP).intValue();
        }
        BigDecimal carbTarget = carbTarget(protein, fat, target);
        BigDecimal low = goals.equation() == null || expenditure == null ? null : expenditure.multiply(new BigDecimal("0.90")).setScale(0,RoundingMode.HALF_UP);
        BigDecimal high = goals.equation() == null || expenditure == null ? null : expenditure.multiply(new BigDecimal("1.10")).setScale(0,RoundingMode.HALF_UP);
        return new Dashboard(day, target, remaining, expenditure, balance, protein,
            carbTarget, fat, history, low, high, latestWeight, goalAdjustment);
    }

    private Goals effectiveGoals(Principal principal, LocalDate date) {
        var health = HealthProfileController.forOwner(database,principal.getName());
        if (health.canEstimate()) {
            return new Goals(null,health.heightCm(),health.age(),health.equation(),health.activityFactor(),null,null,false);
        }
        return goals(principal,date);
    }

    private BigDecimal estimateExpenditure(Goals goals, String owner, LocalDate date, BigDecimal intake) {
        if (goals.maintenanceKcal() != null) {
            return BigDecimal.valueOf(goals.maintenanceKcal());
        }
        if (goals.equation() == null) {
            return null;
        }
        var weight = database.sql("""
            SELECT kg FROM weight_logs WHERE owner = :owner AND log_date <= :date
            ORDER BY log_date DESC, created_at DESC, id DESC LIMIT 1
            """).param("owner", owner).param("date", date).query(BigDecimal.class).optional();
        return weight.map(kg -> {
            BigDecimal resting = restingKcal(goals,kg);
            if (resting.signum() <= 0) return null;
            if (Boolean.TRUE.equals(goals.componentMode())) {
                BigDecimal baseline = resting.divide(BigDecimal.valueOf(1440), 12, RoundingMode.HALF_UP);
                var intervals = database.sql("""
                    SELECT kind, duration_minutes, met FROM activity_logs
                    WHERE owner = :owner AND log_date = :date AND kind <> 'STEPS'
                    """).param("owner", owner).param("date", date).query(Interval.class).list();
                BigDecimal total = resting.add(intake.multiply(new BigDecimal("0.10")));
                for (Interval interval : intervals) {
                    BigDecimal minutes = BigDecimal.valueOf(interval.durationMinutes());
                    BigDecimal rest = baseline.multiply(minutes);
                    BigDecimal gross = interval.kind().equals("SLEEP")
                        ? rest.multiply(new BigDecimal("0.95"))
                        : interval.met().multiply(new BigDecimal("3.5")).multiply(kg)
                            .multiply(minutes).divide(BigDecimal.valueOf(200));
                    total = total.add(gross.subtract(rest));
                }
                return total.setScale(0, RoundingMode.HALF_UP);
            }
            return resting.multiply(goals.activityFactor()).setScale(0, RoundingMode.HALF_UP);
        }).orElse(null);
    }

    static BigDecimal restingKcal(Goals goals, BigDecimal kg) {
        int adjustment = goals.equation().equals("MALE") ? 5 : -161;
        return kg.multiply(BigDecimal.TEN)
            .add(BigDecimal.valueOf(goals.heightCm()).multiply(new BigDecimal("6.25")))
            .add(BigDecimal.valueOf(adjustment - 5L * goals.age()));
    }

    BigDecimal netWorkout(Principal principal, LocalDate date, int minutes, BigDecimal met) {
        if (met == null) return null;
        Goals goals = effectiveGoals(principal,date);
        if (goals.equation() == null) return null;
        return database.sql("""
            SELECT kg FROM weight_logs WHERE owner=:owner AND log_date<=:date
            ORDER BY log_date DESC,created_at DESC,id DESC LIMIT 1
            """).param("owner",principal.getName()).param("date",date).query(BigDecimal.class).optional()
            .map(kg -> {
                BigDecimal resting=restingKcal(goals,kg);
                if(resting.signum()<=0) return null;
                BigDecimal time=BigDecimal.valueOf(minutes);
                BigDecimal gross=met.multiply(new BigDecimal("3.5")).multiply(kg).multiply(time).divide(BigDecimal.valueOf(200));
                BigDecimal baseline=resting.multiply(time).divide(BigDecimal.valueOf(1440),12,RoundingMode.HALF_UP);
                return gross.subtract(baseline).max(BigDecimal.ZERO).setScale(2,RoundingMode.HALF_UP);
            }).orElse(null);
    }

    private static BigDecimal carbTarget(Integer protein, Integer fat, Integer target) {
        if (target == null || protein == null || fat == null) {
            return null;
        }
        long available = target - 4L * protein - 9L * fat;
        return available < 0 ? null : BigDecimal.valueOf(available).divide(BigDecimal.valueOf(4));
    }

    record Goals(@Min(1) @Max(10000) Integer maintenanceKcal, @Min(100) @Max(250) Integer heightCm,
                 @Min(19) @Max(78) Integer age, @Pattern(regexp = "MALE|FEMALE") String equation,
                 @DecimalMin("1.20") @DecimalMax("1.90") @Digits(integer = 1, fraction = 2) BigDecimal activityFactor,
                 @Min(0) @Max(1000) Integer proteinTargetG, @Min(0) @Max(1000) Integer fatTargetG,
                 Boolean componentMode) {
        private static final List<BigDecimal> FACTORS = List.of("1.20", "1.38", "1.55", "1.73", "1.90")
            .stream().map(BigDecimal::new).toList();

        boolean validMode() {
            if (heightCm == null && age == null && equation == null && activityFactor == null) {
                return !Boolean.TRUE.equals(componentMode);
            }
            return maintenanceKcal == null && heightCm != null && age != null && equation != null
                && activityFactor != null && FACTORS.stream().anyMatch(factor -> factor.compareTo(activityFactor) == 0);
        }
    }

    record Interval(String kind, int durationMinutes, BigDecimal met) {}

    record DayTotal(LocalDate date, long meals, BigDecimal kcal, BigDecimal proteinG,
                    BigDecimal carbsG, BigDecimal fatG, long incomplete) {}
    record Dashboard(DayTotal day, Integer calorieTarget, BigDecimal remainingKcal, BigDecimal expenditureKcal,
                     BigDecimal balanceKcal, Integer proteinTargetG, BigDecimal carbsTargetG, Integer fatTargetG,
                     List<DayTotal> history, BigDecimal expenditureSensitivityLowKcal, BigDecimal expenditureSensitivityHighKcal, BigDecimal latestWeightKg, int goalAdjustmentKcal) {}
}
