package ai.nutritrack;

import jakarta.validation.Valid;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.Principal;
import java.security.SecureRandom;
import java.time.ZoneId;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class AccountController {
    private final JdbcClient database;
    private final PasswordEncoder passwords;
    private final String operator;
    private final SecureRandom random = new SecureRandom();

    AccountController(JdbcClient database, PasswordEncoder passwords,
                      @Value("${PILOT_USERNAME}") String operator) {
        this.database = database;
        this.passwords = passwords;
        this.operator = operator;
    }

    @GetMapping("/account")
    Account account(Principal principal) {
        return new Account(principal.getName().equals(operator));
    }

    @PostMapping("/account/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void changePassword(Principal principal, @Valid @RequestBody PasswordChange input, HttpServletRequest request) {
        String owner = principal.getName();
        if (owner.equals(operator)) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        if (input.newPassword().getBytes(StandardCharsets.UTF_8).length > 72 ||
            input.currentPassword().getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        String existing = database.sql("SELECT password_hash FROM pilot_accounts WHERE email = :owner")
            .param("owner", owner).query(String.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.FORBIDDEN));
        if (!passwords.matches(input.currentPassword(), existing)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Current password is incorrect");
        }
        int changed = database.sql("UPDATE pilot_accounts SET password_hash = :newHash WHERE email = :owner AND password_hash = :oldHash")
            .param("newHash", passwords.encode(input.newPassword())).param("owner", owner).param("oldHash", existing).update();
        if (changed != 1) throw new ResponseStatusException(HttpStatus.CONFLICT);
        request.getSession().invalidate();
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
        data.put("profile", profile(principal));
        data.put("nutritionGoals", database.sql("""
            SELECT maintenance_kcal, height_cm, age, equation, activity_factor, protein_target_g, fat_target_g, component_mode
            FROM nutrition_goals WHERE owner = :owner
            """).param("owner", owner).query().listOfRows().stream().findFirst().orElse(null));
        data.put("meals", database.sql("""
            SELECT id, meal_date, name, kcal, protein_g, carbs_g, fat_g, source_kind, source_ref, portion_grams FROM meals
            WHERE owner = :owner ORDER BY meal_date, created_at, id
            """).param("owner", owner).query().listOfRows());
        data.put("workouts", database.sql("""
            SELECT id, log_date, activity, minutes, sets, reps, load_kg FROM workouts
            WHERE owner = :owner ORDER BY log_date, created_at, id
            """).param("owner", owner).query().listOfRows());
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

    @PostMapping("/invites")
    Invite invite(Principal principal) {
        if (!principal.getName().equals(operator)) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        byte[] bytes = new byte[32];
        random.nextBytes(bytes);
        String code = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        database.sql("DELETE FROM pilot_invites WHERE expires_at <= now()").update();
        database.sql("INSERT INTO pilot_invites VALUES (:hash, now() + interval '24 hours')")
            .param("hash", hash(code)).update();
        return new Invite(code);
    }

    @PostMapping("/auth/register")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    void register(@Valid @RequestBody Registration input) {
        String email = input.email().strip().toLowerCase(Locale.ROOT);
        if (email.equalsIgnoreCase(operator)
                || input.password().getBytes(StandardCharsets.UTF_8).length > 72) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        int claimed = database.sql("DELETE FROM pilot_invites WHERE token_hash = :hash AND expires_at > now()")
            .param("hash", hash(input.code().strip())).update();
        if (claimed == 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid or expired invitation");
        }
        int created = database.sql("INSERT INTO pilot_accounts VALUES (:email, :password) ON CONFLICT DO NOTHING")
            .param("email", email).param("password", passwords.encode(input.password())).update();
        if (created == 0) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
    }

    @GetMapping("/profile")
    Profile profile(Principal principal) {
        return database.sql("""
            SELECT display_name, time_zone, daily_kcal FROM pilot_profiles WHERE owner = :owner
            """).param("owner", principal.getName()).query(Profile.class).optional()
            .orElse(new Profile("", "UTC", null));
    }

    @PutMapping("/profile")
    Profile saveProfile(Principal principal, @Valid @RequestBody Profile input) {
        if (!ZoneId.getAvailableZoneIds().contains(input.timeZone())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid time zone");
        }
        database.sql("""
            INSERT INTO pilot_profiles VALUES (:owner, :name, :zone, :target)
            ON CONFLICT (owner) DO UPDATE SET display_name = excluded.display_name,
                time_zone = excluded.time_zone, daily_kcal = excluded.daily_kcal
            """).param("owner", principal.getName()).param("name", input.displayName().strip())
            .param("zone", input.timeZone()).param("target", input.dailyKcal()).update();
        return profile(principal);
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
    void invalidInput() {}

    record Account(boolean operator) {}
    record SessionStatus(boolean authenticated) {}
    record Invite(String code) {}
    record PasswordChange(@NotBlank @Size(max=72) String currentPassword,
                          @NotBlank @Size(min=12,max=72) String newPassword) {}
    record Registration(@NotBlank @Email @Size(max=254) String email,
                        @NotBlank @Size(min=12, max=72) String password,
                        @NotBlank @Size(max=64) String code) {}
    record Profile(@NotBlank @Size(max=80) String displayName,
                   @NotBlank @Size(max=80) String timeZone,
                   @Min(1) @Max(10000) Integer dailyKcal) {}
}
