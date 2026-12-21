package ai.nutritrack;

import jakarta.validation.Valid;
import com.fasterxml.jackson.annotation.JsonInclude;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.security.Principal;
import java.time.LocalDate;
import java.util.List;
import java.util.Objects;
import org.springframework.transaction.annotation.Transactional;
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
    private final PatchRequest patch;

    MealController(JdbcClient database, PatchRequest patch) {
        this.database = database;
        this.patch=patch;
    }

    @GetMapping("/csrf")
    CsrfToken csrf(CsrfToken csrfToken) {
        return csrfToken;
    }

    @GetMapping("/meals")
    @Transactional(readOnly=true)
    List<Meal> meals(Principal principal, @RequestParam(required=false) LocalDate date,
                     @RequestParam(required=false) LocalDate start, @RequestParam(required=false) LocalDate end,
                     @RequestParam(required=false) Integer limit, @RequestParam(defaultValue="0") int offset) {
        if (date != null) {
            if (start != null || end != null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            start = date;
            end = date;
        }
        if (start == null || end == null || end.isBefore(start) || end.isAfter(start.plusDays(365))
                || offset < 0 || limit != null && (limit < 1 || limit > 500))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        int pageSize = limit == null ? (date == null ? 100 : Integer.MAX_VALUE) : limit;
        return database.sql("""
            SELECT id, meal_date, name, kcal, protein_g, carbs_g, fat_g, source_kind, source_ref, portion_grams, meal_type, meal_time FROM meals
            WHERE owner = :owner AND meal_date BETWEEN :start AND :end ORDER BY meal_date, created_at, id LIMIT :limit OFFSET :offset
            """)
            .param("owner", principal.getName()).param("start", start).param("end", end).param("limit",pageSize).param("offset",offset)
            .query(MealController::mapMeal).list().stream().map(meal -> withItems(principal.getName(), meal)).toList();
    }

    @PostMapping("/meals")
    @Transactional
    Meal addMeal(Principal principal, @Valid @RequestBody Meal incoming, @RequestParam(required=false) UUID photoJob) {
        incoming = incoming.normalized();
        String owner = principal.getName();
        lockMeal(owner, incoming.id());
        boolean exists = database.sql("SELECT EXISTS(SELECT 1 FROM meals WHERE owner=:owner AND id=:id)")
            .param("owner", owner).param("id", incoming.id()).query(Boolean.class).single();
        if (exists && !Objects.equals(items(owner, incoming.id()), incoming.items()))
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        Meal saved = mealParameters(database.sql("""
            INSERT INTO meals (owner, id, meal_date, name, kcal, protein_g, carbs_g, fat_g, source_kind, source_ref, portion_grams, meal_type, meal_time, consumed_at)
            VALUES (:owner, :id, :date, :name, :kcal, :protein, :carbs, :fat, :source, :ref, :portion, :type, :time, :consumed)
            ON CONFLICT (owner, id) DO UPDATE SET id = meals.id
            WHERE meals.meal_date = excluded.meal_date
              AND meals.name = excluded.name AND meals.kcal = excluded.kcal
              AND meals.protein_g IS NOT DISTINCT FROM excluded.protein_g
              AND meals.carbs_g IS NOT DISTINCT FROM excluded.carbs_g
              AND meals.fat_g IS NOT DISTINCT FROM excluded.fat_g
              AND meals.source_kind IS NOT DISTINCT FROM excluded.source_kind
              AND meals.source_ref IS NOT DISTINCT FROM excluded.source_ref
              AND meals.portion_grams IS NOT DISTINCT FROM excluded.portion_grams
              AND meals.meal_type IS NOT DISTINCT FROM excluded.meal_type
              AND meals.meal_time IS NOT DISTINCT FROM excluded.meal_time
            RETURNING id, meal_date, name, kcal, protein_g, carbs_g, fat_g, source_kind, source_ref, portion_grams, meal_type, meal_time
            """), principal, incoming)
            .query(MealController::mapMeal).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
        if (!exists) replaceItems(owner, saved.id(), incoming.items());
        if(photoJob!=null) attachPhoto(owner,saved.id(),photoJob);
        return withItems(owner, saved);
    }

    private void attachPhoto(String owner,UUID meal,UUID job) {
        var existing=database.sql("SELECT job_id FROM meal_photo_links WHERE owner=:owner AND meal_id=:meal")
            .param("owner",owner).param("meal",meal).query(UUID.class).optional();
        if(existing.isPresent()){
            if(!existing.get().equals(job)) throw new ResponseStatusException(HttpStatus.CONFLICT);
            return;
        }
        int valid=database.sql("""
            UPDATE analysis_jobs SET expires_at=created_at+interval '30 days',draft=NULL
            WHERE owner=:owner AND id=:job AND state='READY' AND media_key IS NOT NULL AND expires_at>now()
            """).param("owner",owner).param("job",job).update();
        // A transient preview remains usable if private S3 storage is unavailable.
        if(valid==0 && database.sql("""
            SELECT EXISTS(SELECT 1 FROM analysis_jobs WHERE owner=:owner AND id=:job
                AND state='READY' AND expires_at>now() AND media_key IS NULL AND octet_length(photo)>0)
            """).param("owner",owner).param("job",job).query(Boolean.class).single()) return;
        if(valid!=1||database.sql("INSERT INTO meal_photo_links VALUES (:owner,:meal,:job) ON CONFLICT DO NOTHING")
            .param("owner",owner).param("meal",meal).param("job",job).update()!=1)
            throw new ResponseStatusException(HttpStatus.CONFLICT,"Photo is unavailable or already attached");
    }

    @PatchMapping("/meals/{id}")
    @Transactional
    Meal patchMeal(Principal principal, @PathVariable UUID id, @RequestBody com.fasterxml.jackson.databind.JsonNode changes) {
        String owner=principal.getName();
        lockMeal(owner,id);
        Meal current=database.sql("""
            SELECT id,meal_date,name,kcal,protein_g,carbs_g,fat_g,source_kind,source_ref,portion_grams,meal_type,meal_time
            FROM meals WHERE owner=:owner AND id=:id
            """).param("owner",owner).param("id",id).query(MealController::mapMeal).optional()
            .map(meal -> withItems(owner,meal)).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        Meal updated=patch.merge(current,changes,Meal.class,java.util.Set.of("date","name","kcal","proteinG","carbsG",
            "fatG","sourceKind","sourceRef","portionGrams","items","mealType","mealTime"));
        return updateMeal(principal,id,updated);
    }

    @PutMapping("/meals/{id}")
    @Transactional
    Meal updateMeal(Principal principal, @PathVariable UUID id, @Valid @RequestBody Meal incoming) {
        if (!id.equals(incoming.id())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        incoming = incoming.normalized();
        String owner = principal.getName();
        lockMeal(owner,id);
        Meal saved = mealParameters(database.sql("""
            UPDATE meals SET meal_date = :date, name = :name, kcal = :kcal,
                protein_g = :protein, carbs_g = :carbs, fat_g = :fat,
                source_kind = :source, source_ref = :ref, portion_grams = :portion, meal_type=:type, meal_time=:time, consumed_at=:consumed
            WHERE owner = :owner AND id = :id
            RETURNING id, meal_date, name, kcal, protein_g, carbs_g, fat_g, source_kind, source_ref, portion_grams, meal_type, meal_time
            """), principal, incoming).query(MealController::mapMeal).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        replaceItems(owner,id,incoming.items());
        return withItems(owner,saved);
    }

    private void lockMeal(String owner, UUID id) {
        database.sql("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))")
            .param("key",owner + "|" + id).query().singleRow();
    }

    private List<Item> items(String owner, UUID id) {
        List<Item> records = database.sql("""
            SELECT name, grams, kcal, protein_g, carbs_g, fat_g, source_kind, source_ref
            FROM meal_items WHERE owner=:owner AND meal_id=:id ORDER BY position
            """).param("owner",owner).param("id",id).query(Item.class).list();
        return records.isEmpty() ? null : records.stream().map(Item::canonical).toList();
    }

    private Meal withItems(String owner, Meal meal) {
        return new Meal(meal.id(),meal.date(),meal.name(),meal.kcal(),meal.proteinG(),meal.carbsG(),meal.fatG(),
            meal.sourceKind(),meal.sourceRef(),meal.portionGrams(),items(owner,meal.id()),meal.mealType(),meal.mealTime());
    }

    private void replaceItems(String owner, UUID id, List<Item> records) {
        database.sql("DELETE FROM meal_items WHERE owner=:owner AND meal_id=:id")
            .param("owner",owner).param("id",id).update();
        if (records == null) return;
        for (int i=0; i<records.size(); i++) {
            Item item = records.get(i);
            database.sql("""
                INSERT INTO meal_items VALUES (:owner,:id,:position,:name,:grams,:kcal,:protein,:carbs,:fat,:source,:ref)
                """).param("owner",owner).param("id",id).param("position",i).param("name",item.name())
                .param("grams",item.grams(),java.sql.Types.NUMERIC).param("kcal",item.kcal())
                .param("protein",item.proteinG(),java.sql.Types.NUMERIC).param("carbs",item.carbsG(),java.sql.Types.NUMERIC)
                .param("fat",item.fatG(),java.sql.Types.NUMERIC).param("source",item.sourceKind(),java.sql.Types.VARCHAR)
                .param("ref",item.sourceRef(),java.sql.Types.VARCHAR).update();
        }
    }

    private JdbcClient.StatementSpec mealParameters(JdbcClient.StatementSpec statement,
                                                            Principal principal, Meal incoming) {
        String timezone = database.sql("SELECT time_zone FROM pilot_profiles WHERE owner=:owner")
            .param("owner",principal.getName()).query(String.class).optional().orElse("UTC");
        var consumed = incoming.mealTime() == null ? null :
            incoming.date().atTime(incoming.mealTime()).atZone(java.time.ZoneId.of(timezone)).toOffsetDateTime();
        return statement.param("owner", principal.getName()).param("id", incoming.id())
            .param("date", incoming.date()).param("name", incoming.name().strip()).param("kcal", incoming.kcal())
            .param("protein", incoming.proteinG(), java.sql.Types.NUMERIC)
            .param("carbs", incoming.carbsG(), java.sql.Types.NUMERIC)
            .param("fat", incoming.fatG(), java.sql.Types.NUMERIC)
            .param("source", incoming.sourceKind(), java.sql.Types.VARCHAR)
            .param("ref", incoming.sourceRef(), java.sql.Types.VARCHAR)
            .param("portion", incoming.portionGrams(), java.sql.Types.NUMERIC)
            .param("type",incoming.mealType(),java.sql.Types.VARCHAR).param("time",incoming.mealTime(),java.sql.Types.TIME)
            .param("consumed",consumed,java.sql.Types.TIMESTAMP_WITH_TIMEZONE);
    }

    @DeleteMapping("/meals/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void deleteMeal(Principal principal, @PathVariable UUID id) {
        lockMeal(principal.getName(),id);
        database.sql("""
            UPDATE analysis_jobs j SET expires_at=now() FROM meal_photo_links p
            WHERE p.owner=:owner AND p.meal_id=:id AND j.owner=p.owner AND j.id=p.job_id
            """).param("owner",principal.getName()).param("id",id).update();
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
            row.getString("source_ref"), row.getBigDecimal("portion_grams"), null,row.getString("meal_type"),row.getObject("meal_time",java.time.LocalTime.class));
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    record Meal(@NotNull UUID id, @NotNull LocalDate date, @NotBlank @Size(max = 120) String name,
                @NotNull @DecimalMin("0") @DecimalMax("99999.99") @Digits(integer = 5, fraction = 2) BigDecimal kcal,
                @DecimalMin("0") @Digits(integer = 5, fraction = 2) BigDecimal proteinG,
                @DecimalMin("0") @Digits(integer = 5, fraction = 2) BigDecimal carbsG,
                @DecimalMin("0") @Digits(integer = 5, fraction = 2) BigDecimal fatG,
                @Pattern(regexp="manual|mock|bedrock|barcode|catalog") String sourceKind,
                @Size(max=200) String sourceRef,
                @DecimalMin("0.01") @Digits(integer=5,fraction=2) BigDecimal portionGrams,
                @Size(min=1,max=20) List<@NotNull @Valid Item> items,
                @Pattern(regexp="BREAKFAST|LUNCH|DINNER|SNACK") String mealType,
                java.time.LocalTime mealTime) {
        Meal normalized() {
            if (items == null) return this;
            List<Item> normalized = items.stream().map(Item::canonical).toList();
            BigDecimal total = sum(normalized, Item::kcal);
            BigDecimal protein = sum(normalized, Item::proteinG);
            BigDecimal carbs = sum(normalized, Item::carbsG);
            BigDecimal fat = sum(normalized, Item::fatG);
            BigDecimal grams = sum(normalized, Item::grams);
            for (BigDecimal value : new BigDecimal[]{total, protein, carbs, fat, grams}) {
                if (value != null && value.compareTo(new BigDecimal("99999.99")) > 0)
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Meal totals exceed supported bounds");
            }
            return new Meal(id,date,name,total,protein,carbs,fat,null,null,grams,normalized,mealType,mealTime);
        }

        private static BigDecimal sum(List<Item> items, java.util.function.Function<Item,BigDecimal> field) {
            BigDecimal total = BigDecimal.ZERO;
            for (Item item : items) {
                BigDecimal value = field.apply(item);
                if (value == null) return null;
                total = total.add(value);
            }
            return total;
        }
    }

    @JsonInclude(JsonInclude.Include.NON_NULL)
    record Item(@NotBlank @Size(max=120) String name,
                @DecimalMin("0.01") @Digits(integer=5,fraction=2) BigDecimal grams,
                @NotNull @DecimalMin("0") @Digits(integer=5,fraction=2) BigDecimal kcal,
                @DecimalMin("0") @Digits(integer=5,fraction=2) BigDecimal proteinG,
                @DecimalMin("0") @Digits(integer=5,fraction=2) BigDecimal carbsG,
                @DecimalMin("0") @Digits(integer=5,fraction=2) BigDecimal fatG,
                @Pattern(regexp="manual|mock|bedrock|barcode|catalog") String sourceKind,
                @Size(max=200) String sourceRef) {
        Item canonical() {
            return new Item(name.strip(), number(grams), number(kcal), number(proteinG), number(carbsG),
                number(fatG), sourceKind, sourceRef);
        }
        private static BigDecimal number(BigDecimal value) {
            return value == null ? null : value.stripTrailingZeros();
        }
    }
}
