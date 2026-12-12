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
    Goals goals(Principal principal) {
        return database.sql("""
            SELECT maintenance_kcal, height_cm, age, equation, activity_factor, protein_target_g, fat_target_g
            FROM nutrition_goals WHERE owner = :owner
            """).param("owner", principal.getName()).query(Goals.class).optional()
            .orElse(new Goals(null, null, null, null, null, null, null));
    }

    @PutMapping("/goals")
    Goals saveGoals(Principal principal, @Valid @RequestBody Goals input) {
        if (!input.validMode()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose one expenditure method");
        }
        database.sql("""
            INSERT INTO nutrition_goals (owner, maintenance_kcal, height_cm, age, equation, activity_factor,
                protein_target_g, fat_target_g)
            VALUES (:owner, :maintenance, :height, :age, :equation, :factor, :protein, :fat)
            ON CONFLICT (owner) DO UPDATE SET maintenance_kcal = excluded.maintenance_kcal,
                height_cm = excluded.height_cm, age = excluded.age, equation = excluded.equation,
                activity_factor = excluded.activity_factor, protein_target_g = excluded.protein_target_g,
                fat_target_g = excluded.fat_target_g
            """).param("owner", principal.getName()).param("maintenance", input.maintenanceKcal(), Types.INTEGER)
            .param("height", input.heightCm(), Types.INTEGER).param("age", input.age(), Types.INTEGER)
            .param("equation", input.equation(), Types.VARCHAR).param("factor", input.activityFactor(), Types.NUMERIC)
            .param("protein", input.proteinTargetG(), Types.INTEGER).param("fat", input.fatTargetG(), Types.INTEGER).update();
        return input;
    }

    @GetMapping("/dashboard")
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    Dashboard dashboard(Principal principal, @RequestParam LocalDate date) {
        String owner = principal.getName();
        Goals goals = goals(principal);
        List<DayTotal> history = database.sql("""
            SELECT meal_date AS date, count(*) AS meals, sum(kcal) AS kcal,
                sum(protein_g) AS protein_g, sum(carbs_g) AS carbs_g, sum(fat_g) AS fat_g,
                count(*) FILTER (WHERE protein_g IS NULL OR carbs_g IS NULL OR fat_g IS NULL) AS incomplete
            FROM meals WHERE owner = :owner AND meal_date BETWEEN :start AND :date
            GROUP BY meal_date ORDER BY meal_date DESC
            """).param("owner", owner).param("start", date.minusDays(6)).param("date", date).query(DayTotal.class).list();
        DayTotal day = history.stream().filter(point -> point.date().equals(date)).findFirst()
            .orElse(new DayTotal(date, 0, BigDecimal.ZERO, null, null, null, 0));
        Integer target = database.sql("SELECT daily_kcal FROM pilot_profiles WHERE owner = :owner AND daily_kcal IS NOT NULL")
            .param("owner", owner).query(Integer.class).optional().orElse(null);
        BigDecimal remaining = target == null ? null : BigDecimal.valueOf(target).subtract(day.kcal());
        BigDecimal expenditure = estimateExpenditure(goals, owner, date);
        BigDecimal balance = expenditure == null || day.meals() == 0 ? null : day.kcal().subtract(expenditure);
        BigDecimal carbTarget = carbTarget(goals, target);
        return new Dashboard(day, target, remaining, expenditure, balance, goals.proteinTargetG(),
            carbTarget, goals.fatTargetG(), history);
    }

    private BigDecimal estimateExpenditure(Goals goals, String owner, LocalDate date) {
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
            int adjustment = goals.equation().equals("MALE") ? 5 : -161;
            BigDecimal resting = kg.multiply(BigDecimal.TEN)
                .add(BigDecimal.valueOf(goals.heightCm()).multiply(new BigDecimal("6.25")))
                .add(BigDecimal.valueOf(adjustment - 5L * goals.age()));
            return resting.signum() > 0
                ? resting.multiply(goals.activityFactor()).setScale(0, RoundingMode.HALF_UP) : null;
        }).orElse(null);
    }

    private static BigDecimal carbTarget(Goals goals, Integer target) {
        if (target == null || goals.proteinTargetG() == null || goals.fatTargetG() == null) {
            return null;
        }
        long available = target - 4L * goals.proteinTargetG() - 9L * goals.fatTargetG();
        return available < 0 ? null : BigDecimal.valueOf(available).divide(BigDecimal.valueOf(4));
    }

    record Goals(@Min(1) @Max(10000) Integer maintenanceKcal, @Min(100) @Max(250) Integer heightCm,
                 @Min(19) @Max(78) Integer age, @Pattern(regexp = "MALE|FEMALE") String equation,
                 @DecimalMin("1.20") @DecimalMax("1.90") @Digits(integer = 1, fraction = 2) BigDecimal activityFactor,
                 @Min(0) @Max(1000) Integer proteinTargetG, @Min(0) @Max(1000) Integer fatTargetG) {
        private static final List<BigDecimal> FACTORS = List.of("1.20", "1.38", "1.55", "1.73", "1.90")
            .stream().map(BigDecimal::new).toList();

        boolean validMode() {
            if (heightCm == null && age == null && equation == null && activityFactor == null) {
                return true;
            }
            return maintenanceKcal == null && heightCm != null && age != null && equation != null
                && activityFactor != null && FACTORS.stream().anyMatch(factor -> factor.compareTo(activityFactor) == 0);
        }
    }

    record DayTotal(LocalDate date, long meals, BigDecimal kcal, BigDecimal proteinG,
                    BigDecimal carbsG, BigDecimal fatG, long incomplete) {}
    record Dashboard(DayTotal day, Integer calorieTarget, BigDecimal remainingKcal, BigDecimal expenditureKcal,
                     BigDecimal balanceKcal, Integer proteinTargetG, BigDecimal carbsTargetG, Integer fatTargetG,
                     List<DayTotal> history) {}
}
