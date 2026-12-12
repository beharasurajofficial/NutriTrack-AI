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
            SELECT id, meal_date, name, kcal FROM meals
            WHERE owner = :owner AND meal_date = :date ORDER BY created_at, id
            """)
            .param("owner", principal.getName()).param("date", date)
            .query(MealController::mapMeal).list();
    }

    @PostMapping("/meals")
    Meal addMeal(Principal principal, @Valid @RequestBody Meal incoming) {
        String name = incoming.name().strip();
        return database.sql("""
            INSERT INTO meals (owner, id, meal_date, name, kcal)
            VALUES (:owner, :id, :date, :name, :kcal)
            ON CONFLICT (owner, id) DO UPDATE SET id = meals.id
            WHERE meals.meal_date = excluded.meal_date
              AND meals.name = excluded.name AND meals.kcal = excluded.kcal
            RETURNING id, meal_date, name, kcal
            """)
            .param("owner", principal.getName()).param("id", incoming.id())
            .param("date", incoming.date()).param("name", name).param("kcal", incoming.kcal())
            .query(MealController::mapMeal).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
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
            row.getString("name"), row.getBigDecimal("kcal"));
    }

    record Meal(@NotNull UUID id, @NotNull LocalDate date, @NotBlank @Size(max = 120) String name,
                @NotNull @DecimalMin("0") @DecimalMax("99999.99") @Digits(integer = 5, fraction = 2) BigDecimal kcal) {}
}
