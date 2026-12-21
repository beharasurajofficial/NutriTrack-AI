package ai.nutritrack;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.Principal;
import java.time.ZoneId;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class AccountController {
    private final JdbcClient database;
    private final String operator;
    private final PatchRequest patch;

    AccountController(JdbcClient database, PatchRequest patch,
                      @Value("${PILOT_USERNAME}") String operator) {
        this.database = database;
        this.patch=patch;
        this.operator = operator;
    }

    @GetMapping("/account")
    Account account(Principal principal) {
        boolean admin=principal.getName().equals(operator);
        String username=admin?operator:database.sql("SELECT username FROM pilot_accounts WHERE email=:owner")
            .param("owner",principal.getName()).query(String.class).single();
        return new Account(admin,username,admin?null:principal.getName());
    }

    @PostMapping("/account/streak")
    @Transactional
    LoginStreak.Result streak(Principal principal) {
        return LoginStreak.record(database, principal.getName());
    }

    @GetMapping("/session")
    SessionStatus session(Principal principal) {
        return new SessionStatus(principal != null);
    }

    @GetMapping(value = "/account/export", produces = "application/json")
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    ResponseEntity<Map<String, Object>> export(Principal principal) {
        String owner = principal.getName();
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("version", 1);
        data.put("account", owner);
        data.put("username",account(principal).username());
        data.put("accountId", database.sql("SELECT account_id FROM pilot_owners WHERE owner=:owner").param("owner", owner).query(java.util.UUID.class).single());
        data.put("profile", profile(principal, null));
        data.put("healthProfile", HealthProfileController.forOwner(database, owner));
        data.put("wellnessGoal", WellnessGoalController.get(database,owner));
        data.put("assistantHistory", database.sql("SELECT mode,log_date,question,answer,created_at FROM assistant_history WHERE owner=:owner ORDER BY created_at,id")
            .param("owner",owner).query().listOfRows());
        data.put("profileAvatar", database.sql("SELECT preset,encode(photo,'base64') AS jpeg_base64 FROM profile_avatars WHERE owner=:owner")
            .param("owner",owner).query().listOfRows().stream().findFirst().orElse(null));
        data.put("nutritionGoals", database.sql("""
            SELECT maintenance_kcal, height_cm, age, equation, activity_factor, protein_target_g, fat_target_g, component_mode
            FROM nutrition_goal_history WHERE owner = :owner AND effective_date <= CURRENT_DATE ORDER BY effective_date DESC LIMIT 1
            """).param("owner", owner).query().listOfRows().stream().findFirst().orElse(null));
        data.put("calorieTargetHistory", database.sql("SELECT effective_date,daily_kcal FROM calorie_target_history WHERE owner=:owner ORDER BY effective_date")
            .param("owner", owner).query().listOfRows());
        data.put("nutritionGoalHistory", database.sql("""
            SELECT effective_date, maintenance_kcal, height_cm, age, equation, activity_factor,
                protein_target_g, fat_target_g, component_mode
            FROM nutrition_goal_history WHERE owner=:owner ORDER BY effective_date
            """).param("owner", owner).query().listOfRows());
        data.put("meals", database.sql("""
            SELECT id, meal_date, name, kcal, protein_g, carbs_g, fat_g, source_kind, source_ref, portion_grams, meal_type, meal_time, consumed_at FROM meals
            WHERE owner = :owner ORDER BY meal_date, created_at, id
            """).param("owner", owner).query().listOfRows());
        data.put("mealItems", database.sql("""
            SELECT meal_id, position, name, grams, kcal, protein_g, carbs_g, fat_g, source_kind, source_ref
            FROM meal_items WHERE owner=:owner ORDER BY meal_id,position
            """).param("owner",owner).query().listOfRows());
        data.put("workouts", database.sql("""
            SELECT id, log_date, activity, minutes, sets, reps, load_kg, start_time, met, net_kcal_estimate FROM workouts
            WHERE owner = :owner ORDER BY log_date, created_at, id
            """).param("owner", owner).query().listOfRows());
        data.put("workoutExercises", database.sql("SELECT workout_id,position,name,sets,reps,load_kg FROM workout_exercises WHERE owner=:owner ORDER BY workout_id,position")
            .param("owner",owner).query().listOfRows());
        data.put("loginDays", database.sql("SELECT login_date FROM login_days WHERE owner=:owner ORDER BY login_date")
            .param("owner", owner).query(java.time.LocalDate.class).list());
        data.put("weights", database.sql("""
            SELECT id, log_date, kg FROM weight_logs
            WHERE owner = :owner ORDER BY log_date, created_at, id
            """).param("owner", owner).query().listOfRows());
        data.put("activity", database.sql("""
            SELECT id, log_date, kind, start_minute, duration_minutes, met, steps FROM activity_logs
            WHERE owner = :owner ORDER BY log_date, start_minute, id
            """).param("owner", owner).query().listOfRows());
        return ResponseEntity.ok().header(HttpHeaders.CONTENT_DISPOSITION,
            "attachment; filename=\"nutritrack-export.json\"").body(data);
    }

    @GetMapping("/profile")
    Profile profile(Principal principal, @RequestParam(required=false) java.time.LocalDate date) {
        var effective = date == null ? java.time.LocalDate.now() : date;
        return database.sql("""
            SELECT display_name, time_zone, (SELECT daily_kcal FROM calorie_target_history WHERE owner=:owner AND effective_date<=:date ORDER BY effective_date DESC LIMIT 1) AS daily_kcal FROM pilot_profiles WHERE owner = :owner
            """).param("owner", principal.getName()).param("date", effective).query(Profile.class).optional()
            .orElse(new Profile("", "UTC", null));
    }

    @PutMapping("/daily-target")
    @Transactional
    Profile saveDailyTarget(Principal principal, @Valid @RequestBody DailyTarget target,
                            @RequestParam(required=false) java.time.LocalDate date) {
        lockOwner(principal);
        Profile current = profile(principal,date);
        return saveProfile(principal,new Profile(current.displayName(),current.timeZone(),target.dailyKcal()),date);
    }

    @PatchMapping("/profile")
    @Transactional
    Profile patchProfile(Principal principal, @RequestBody com.fasterxml.jackson.databind.JsonNode changes,
                         @RequestParam(required=false) java.time.LocalDate date) {
        lockOwner(principal);
        Profile updated=patch.merge(profile(principal,date),changes,Profile.class,
            java.util.Set.of("displayName","timeZone","dailyKcal"));
        return saveProfile(principal,updated,date);
    }

    private void lockOwner(Principal principal) {
        database.sql("SELECT owner FROM pilot_owners WHERE owner=:owner FOR UPDATE")
            .param("owner",principal.getName()).query(String.class).single();
    }

    @PutMapping("/profile")
    @Transactional
    Profile saveProfile(Principal principal, @Valid @RequestBody Profile input, @RequestParam(required=false) java.time.LocalDate date) {
        lockOwner(principal);
        if (!ZoneId.getAvailableZoneIds().contains(input.timeZone())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid time zone");
        }
        database.sql("""
            INSERT INTO pilot_profiles VALUES (:owner, :name, :zone, :target)
            ON CONFLICT (owner) DO UPDATE SET display_name = excluded.display_name,
                time_zone = excluded.time_zone, daily_kcal = excluded.daily_kcal
            """).param("owner", principal.getName()).param("name", input.displayName().strip())
            .param("zone", input.timeZone()).param("target", input.dailyKcal()).update();
        database.sql("""
            INSERT INTO calorie_target_history VALUES (:owner,:date,:target)
            ON CONFLICT(owner,effective_date) DO UPDATE SET daily_kcal=excluded.daily_kcal
            """).param("owner", principal.getName()).param("date", date == null ? java.time.LocalDate.of(1,1,1) : date)
            .param("target", input.dailyKcal(), java.sql.Types.INTEGER).update();
        return profile(principal, date);
    }

    static String hash(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException(exception);
        }
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    org.springframework.http.ProblemDetail invalidInput() {
        return org.springframework.http.ProblemDetail.forStatusAndDetail(HttpStatus.BAD_REQUEST, "Check the supplied fields.");
    }

    record DailyTarget(@Min(1) @Max(10000) Integer dailyKcal) {}
    record Account(boolean operator, String username, String email) {}
    record SessionStatus(boolean authenticated) {}
    record PasswordChange(@NotBlank @Size(max=72) String currentPassword,
                          @NotBlank @Size(min=12,max=72) String newPassword) {}
    record Registration(@NotBlank @Email @Size(max=254) String email,
                        @NotBlank @Size(min=12, max=72) String password,
                        @NotBlank @Pattern(regexp="[A-Za-z0-9_]{3,32}") String username) {}
    record Profile(@NotBlank @Size(max=80) String displayName,
                   @NotBlank @Size(max=80) String timeZone,
                   @Min(1) @Max(10000) Integer dailyKcal) {}
}
