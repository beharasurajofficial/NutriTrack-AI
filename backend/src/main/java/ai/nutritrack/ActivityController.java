package ai.nutritrack;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.security.Principal;
import java.sql.Types;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/activity")
class ActivityController {
    private final JdbcClient db;

    ActivityController(JdbcClient db) { this.db = db; }

    @GetMapping
    List<Activity> list(Principal principal, @RequestParam LocalDate date) {
        return db.sql("""
            SELECT id, log_date AS date, kind, start_minute, duration_minutes, met, steps
            FROM activity_logs WHERE owner = :owner AND log_date = :date ORDER BY start_minute NULLS LAST, id
            """).param("owner", principal.getName()).param("date", date).query(Activity.class).list();
    }

    @PostMapping
    @Transactional
    Activity add(Principal principal, @Valid @RequestBody Activity input) {
        String owner = principal.getName();
        boolean steps = input.kind().equals("STEPS");
        boolean sleep = input.kind().equals("SLEEP");
        if (steps ? (input.steps() == null || input.startMinute() != null || input.durationMinutes() != null || input.met() != null)
                : (input.steps() != null || input.startMinute() == null || input.durationMinutes() == null
                   || input.startMinute() + input.durationMinutes() > 1440 || (sleep ? input.met() != null : input.met() == null))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid activity interval");
        }
        db.sql("SELECT pg_advisory_xact_lock(hashtextextended(:owner, 0))").param("owner", owner).query().singleRow();
        var existing = db.sql("""
            SELECT id, log_date AS date, kind, start_minute, duration_minutes, met, steps
            FROM activity_logs WHERE owner = :owner AND id = :id
            """).param("owner", owner).param("id", input.id()).query(Activity.class).optional();
        if (existing.isPresent()) {
            Activity saved = existing.get();
            if (saved.equals(input) || (saved.met() != null && input.met() != null
                && saved.met().compareTo(input.met()) == 0 && saved.withoutMet().equals(input.withoutMet()))) return saved;
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        int overlaps = db.sql("""
            SELECT count(*) FROM activity_logs WHERE owner = :owner AND log_date = :date
            AND ((:kind = 'STEPS' AND kind = 'STEPS') OR
                (:kind <> 'STEPS' AND kind <> 'STEPS' AND start_minute < :end
                  AND start_minute + duration_minutes > :start))
            """).param("owner", owner).param("date", input.date()).param("kind", input.kind())
            .param("start", steps ? null : input.startMinute(), Types.INTEGER)
            .param("end", steps ? null : input.startMinute() + input.durationMinutes(), Types.INTEGER)
            .query(Integer.class).single();
        if (overlaps > 0) throw new ResponseStatusException(HttpStatus.CONFLICT, "Activity overlaps an existing record");
        db.sql("""
            INSERT INTO activity_logs VALUES (:owner, :id, :date, :kind, :start, :duration, :met, :steps)
            """).param("owner", owner).param("id", input.id()).param("date", input.date()).param("kind", input.kind())
            .param("start", input.startMinute(), Types.INTEGER).param("duration", input.durationMinutes(), Types.INTEGER)
            .param("met", input.met(), Types.NUMERIC).param("steps", input.steps(), Types.INTEGER).update();
        return input;
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(Principal principal, @PathVariable UUID id) {
        if (db.sql("DELETE FROM activity_logs WHERE owner = :owner AND id = :id")
            .param("owner", principal.getName()).param("id", id).update() == 0)
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    record Activity(@NotNull UUID id, @NotNull LocalDate date, @NotNull @Pattern(regexp="SLEEP|WALKING|WORKOUT|STEPS") String kind,
                    @Min(0) @Max(1439) Integer startMinute, @Min(1) @Max(1440) Integer durationMinutes,
                    @DecimalMin("1") @DecimalMax("25") @Digits(integer=2,fraction=2) BigDecimal met,
                    @Min(0) @Max(100000) Integer steps) {
        Activity withoutMet() { return new Activity(id, date, kind, startMinute, durationMinutes, null, steps); }
    }
}
