package ai.nutritrack;

import jakarta.validation.Valid;
import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.security.Principal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class MealController {
    private final JdbcClient database;

    MealController(JdbcClient database) {
        this.database = database;
    }

    @GetMapping("/csrf")
    CsrfToken csrf(CsrfToken csrfToken) {
        return csrfToken;
    }

    @GetMapping("/meals")
    List<Meal> meals(Principal principal, @RequestParam LocalDate date) {
        return database.sql("""
            SELECT id, meal_date, name, kcal, protein_g, carbs_g, fat_g, source_kind, source_ref, portion_grams FROM meals
            WHERE owner = :owner AND meal_date = :date ORDER BY created_at, id
            """)
            .param("owner", principal.getName()).param("date", date)
            .query(MealController::mapMeal).list();
    }

    @PostMapping("/meals")
    Meal addMeal(Principal principal, @Valid @RequestBody Meal incoming) {
        return mealParameters(database.sql("""
            INSERT INTO meals (owner, id, meal_date, name, kcal, protein_g, carbs_g, fat_g, source_kind, source_ref, portion_grams)
            VALUES (:owner, :id, :date, :name, :kcal, :protein, :carbs, :fat, :source, :ref, :portion)
            ON CONFLICT (owner, id) DO UPDATE SET id = meals.id
            WHERE meals.meal_date = excluded.meal_date
              AND meals.name = excluded.name AND meals.kcal = excluded.kcal
              AND meals.protein_g IS NOT DISTINCT FROM excluded.protein_g
              AND meals.carbs_g IS NOT DISTINCT FROM excluded.carbs_g
              AND meals.fat_g IS NOT DISTINCT FROM excluded.fat_g
              AND meals.source_kind IS NOT DISTINCT FROM excluded.source_kind
              AND meals.source_ref IS NOT DISTINCT FROM excluded.source_ref
              AND meals.portion_grams IS NOT DISTINCT FROM excluded.portion_grams
            RETURNING id, meal_date, name, kcal, protein_g, carbs_g, fat_g, source_kind, source_ref, portion_grams
            """), principal, incoming)
            .query(MealController::mapMeal).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
    }

    @PutMapping("/meals/{id}")
    Meal updateMeal(Principal principal, @PathVariable UUID id, @Valid @RequestBody Meal incoming) {
        if (!id.equals(incoming.id())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        return mealParameters(database.sql("""
            UPDATE meals SET meal_date = :date, name = :name, kcal = :kcal,
                protein_g = :protein, carbs_g = :carbs, fat_g = :fat,
                source_kind = :source, source_ref = :ref, portion_grams = :portion
            WHERE owner = :owner AND id = :id
            RETURNING id, meal_date, name, kcal, protein_g, carbs_g, fat_g, source_kind, source_ref, portion_grams
            """), principal, incoming).query(MealController::mapMeal).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    private static JdbcClient.StatementSpec mealParameters(JdbcClient.StatementSpec statement,
                                                            Principal principal, Meal incoming) {
        return statement.param("owner", principal.getName()).param("id", incoming.id())
            .param("date", incoming.date()).param("name", incoming.name().strip()).param("kcal", incoming.kcal())
            .param("protein", incoming.proteinG(), java.sql.Types.NUMERIC)
            .param("carbs", incoming.carbsG(), java.sql.Types.NUMERIC)
            .param("fat", incoming.fatG(), java.sql.Types.NUMERIC)
            .param("source", incoming.sourceKind(), java.sql.Types.VARCHAR)
            .param("ref", incoming.sourceRef(), java.sql.Types.VARCHAR)
            .param("portion", incoming.portionGrams(), java.sql.Types.NUMERIC);
    }

    @DeleteMapping("/meals/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteMeal(Principal principal, @PathVariable UUID id) {
        int removed = database.sql("DELETE FROM meals WHERE owner = :owner AND id = :id")
            .param("owner", principal.getName()).param("id", id).update();
        if (removed == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    private static Meal mapMeal(java.sql.ResultSet row, int index) throws java.sql.SQLException {
        return new Meal(row.getObject("id", UUID.class), row.getObject("meal_date", LocalDate.class),
            row.getString("name"), row.getBigDecimal("kcal"), row.getBigDecimal("protein_g"),
            row.getBigDecimal("carbs_g"), row.getBigDecimal("fat_g"), row.getString("source_kind"),
            row.getString("source_ref"), row.getBigDecimal("portion_grams"));
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    record Meal(@NotNull UUID id, @NotNull LocalDate date, @NotBlank @Size(max = 120) String name,
                @NotNull @DecimalMin("0") @DecimalMax("99999.99") @Digits(integer = 5, fraction = 2) BigDecimal kcal,
                @DecimalMin("0") @Digits(integer = 5, fraction = 2) BigDecimal proteinG,
                @DecimalMin("0") @Digits(integer = 5, fraction = 2) BigDecimal carbsG,
                @DecimalMin("0") @Digits(integer = 5, fraction = 2) BigDecimal fatG,
                @Pattern(regexp="manual|mock|bedrock|barcode|catalog") String sourceKind,
                @Size(max=200) String sourceRef,
                @DecimalMin("0.01") @Digits(integer=5,fraction=2) BigDecimal portionGrams) {}
}
