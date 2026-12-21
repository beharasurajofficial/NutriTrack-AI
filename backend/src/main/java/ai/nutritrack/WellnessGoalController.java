package ai.nutritrack;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.security.Principal;
import java.time.LocalDate;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;

@RestController
@RequestMapping("/api/v1/wellness-goal")
class WellnessGoalController {
    private final JdbcClient db;
    private final HealthProfileController health;
    private final FitnessController fitness;
    private final AccountController accounts;

    WellnessGoalController(JdbcClient db, HealthProfileController health, FitnessController fitness, AccountController accounts) {
        this.db=db; this.health=health; this.fitness=fitness; this.accounts=accounts;
    }

    static Goal get(JdbcClient db,String owner) {
        return db.sql("SELECT status,goal,target_weight FROM wellness_goals WHERE owner=:owner")
            .param("owner",owner).query(Goal.class).optional().orElse(new Goal("NEW",null,null));
    }
    @GetMapping
    Goal get(Principal principal) { return get(db,principal.getName()); }

    @PostMapping("/skip")
    Goal skip(Principal principal) {
        db.sql("INSERT INTO wellness_goals(owner,status) VALUES (:owner,'SKIPPED') ON CONFLICT DO NOTHING")
            .param("owner",principal.getName()).update();
        return get(principal);
    }

    @PutMapping
    @Transactional
    Goal setup(Principal principal,@Valid @RequestBody Setup input) {
        if (!input.health().canEstimate() || input.weight().compareTo(BigDecimal.valueOf(25))<0
                || input.weight().compareTo(BigDecimal.valueOf(350))>0)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Complete the adult profile and current weight");
        if (!input.goal().equals("MAINTAIN") && (input.targetWeight()==null ||
                (input.goal().equals("LOSE") && input.targetWeight().compareTo(input.weight())>=0) ||
                (input.goal().equals("GAIN") && input.targetWeight().compareTo(input.weight())<=0)))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Choose a target weight consistent with your goal");
        if (input.date().isAfter(LocalDate.now().plusDays(1))) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        health.save(principal,input.health());
        fitness.addWeight(principal,new FitnessController.Weight(input.weightId(),input.date(),input.weight()));
        accounts.saveDailyTarget(principal,new AccountController.DailyTarget(null),input.date());
        db.sql("""
            INSERT INTO wellness_goals(owner,status,goal,target_weight) VALUES (:owner,'COMPLETE',:goal,:target)
            ON CONFLICT(owner) DO UPDATE SET status='COMPLETE',goal=excluded.goal,target_weight=excluded.target_weight
            """).param("owner",principal.getName()).param("goal",input.goal())
            .param("target",input.targetWeight(),java.sql.Types.NUMERIC).update();
        return get(principal);
    }

    static int adjustment(Goal goal,BigDecimal weight,Integer height,BigDecimal maintenance) {
        if (!"COMPLETE".equals(goal.status()) || weight==null || height==null || maintenance==null || goal.targetWeight()==null)
            return 0;
        double metres=height/100.0;
        double bmi=weight.doubleValue()/(metres*metres);
        double goalBmi=goal.targetWeight().doubleValue()/(metres*metres);
        if ("LOSE".equals(goal.goal()) && weight.compareTo(goal.targetWeight())>0 && bmi>=18.5 && goalBmi>=18.5
                && maintenance.doubleValue()-300>=1500) return -300;
        if ("GAIN".equals(goal.goal()) && weight.compareTo(goal.targetWeight())<0) return 300;
        return 0;
    }

    record Goal(String status,String goal,BigDecimal targetWeight) {}
    record Setup(@NotNull @Valid HealthProfileController.HealthProfile health,
                 @NotNull @DecimalMin("25") @DecimalMax("350") @Digits(integer=3,fraction=2) BigDecimal weight,
                 @NotNull UUID weightId,@NotNull LocalDate date,
                 @NotNull @Pattern(regexp="LOSE|GAIN|MAINTAIN") String goal,
                 @DecimalMin("25") @DecimalMax("350") @Digits(integer=3,fraction=2) BigDecimal targetWeight) {}
}
