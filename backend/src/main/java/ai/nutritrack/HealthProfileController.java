package ai.nutritrack;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.security.Principal;
import java.sql.Types;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/health-profile")
class HealthProfileController {
    private final JdbcClient db;

    HealthProfileController(JdbcClient db) { this.db = db; }

    static HealthProfile forOwner(JdbcClient db, String owner) {
        return db.sql("""
            SELECT COALESCE(p.display_name,'') AS display_name, h.height_cm, h.age, h.equation,
                   h.activity_factor, h.blood_group, h.allergies, h.medical_conditions, h.dietary_preferences
            FROM pilot_owners o LEFT JOIN pilot_profiles p ON p.owner=o.owner
            LEFT JOIN health_profiles h ON h.owner=o.owner WHERE o.owner=:owner
            """).param("owner", owner).query(HealthProfile.class).single();
    }

    @GetMapping
    HealthProfile get(Principal principal) {
        return forOwner(db, principal.getName());
    }

    @PutMapping
    @Transactional
    HealthProfile save(Principal principal, @Valid @RequestBody HealthProfile input) {
        if (input.activityFactor() != null && java.util.List.of("1.20","1.38","1.55","1.73","1.90")
                .stream().map(BigDecimal::new).noneMatch(factor -> factor.compareTo(input.activityFactor())==0))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a valid activity level");
        String owner = principal.getName();
        db.sql("SELECT owner FROM pilot_owners WHERE owner=:owner FOR UPDATE").param("owner",owner).query(String.class).single();
        db.sql("""
            INSERT INTO pilot_profiles(owner,display_name,time_zone,daily_kcal) VALUES (:owner,:name,'UTC',NULL)
            ON CONFLICT(owner) DO UPDATE SET display_name=excluded.display_name
            """).param("owner",owner).param("name",input.displayName().strip()).update();
        db.sql("""
            INSERT INTO health_profiles(owner,height_cm,age,equation,activity_factor,blood_group,allergies,medical_conditions,dietary_preferences)
            VALUES (:owner,:height,:age,:equation,:factor,:blood,:allergies,:conditions,:diet)
            ON CONFLICT(owner) DO UPDATE SET height_cm=excluded.height_cm,age=excluded.age,equation=excluded.equation,
                activity_factor=excluded.activity_factor,blood_group=excluded.blood_group,allergies=excluded.allergies,
                medical_conditions=excluded.medical_conditions,dietary_preferences=excluded.dietary_preferences
            """).param("owner",owner).param("height",input.heightCm(),Types.INTEGER).param("age",input.age(),Types.INTEGER)
            .param("equation",input.equation(),Types.VARCHAR).param("factor",input.activityFactor(),Types.NUMERIC)
            .param("blood",input.bloodGroup(),Types.VARCHAR).param("allergies",input.allergies(),Types.VARCHAR)
            .param("conditions",input.medicalConditions(),Types.VARCHAR).param("diet",input.dietaryPreferences(),Types.VARCHAR).update();
        return get(principal);
    }

    record HealthProfile(@NotBlank @Size(max=80) String displayName,
        @Min(100) @Max(250) Integer heightCm, @Min(1) @Max(120) Integer age,
        @Pattern(regexp="MALE|FEMALE") String equation,
        @DecimalMin("1.20") @DecimalMax("1.90") @Digits(integer=1,fraction=2) BigDecimal activityFactor,
        @Pattern(regexp="(?:A|B|AB|O)[+-]") String bloodGroup,
        @Size(max=500) String allergies, @Size(max=1000) String medicalConditions,
        @Size(max=500) String dietaryPreferences) {
        boolean canEstimate() {
            return heightCm != null && age != null && age >= 19 && age <= 78 && equation != null && activityFactor != null;
        }
    }
}
