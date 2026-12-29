package ai.nutritrack;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import java.security.Principal;
import java.time.LocalDate;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/assistant")
class AssistantController {
    private final AnalysisController analysis;
    private final NutritionController nutrition;
    private final AnalyticsController analytics;
    private final Sentinel sentinel;
    private final org.springframework.jdbc.core.simple.JdbcClient db;

    AssistantController(AnalysisController analysis, NutritionController nutrition, AnalyticsController analytics, org.springframework.jdbc.core.simple.JdbcClient db, Sentinel sentinel) {
        this.analysis = analysis;
        this.nutrition = nutrition;
        this.analytics=analytics;this.db=db;this.sentinel=sentinel;
    }

    @PostMapping
    Answer answer(Principal principal, @Valid @RequestBody Question question) {
        var dashboard=nutrition.dashboard(principal,question.date());
        var report=analytics.report(principal,question.date().minusDays(6),question.date());
        var goal=WellnessGoalController.get(db,principal.getName());
        String owner=principal.getName();
        boolean personal=question.topic()==Topic.NUTRITION || question.topic()==Topic.FITNESS;
        String text=question.question()==null?"":question.question().strip();
        if(personal && text.isEmpty()) throw new org.springframework.web.server.ResponseStatusException(
            org.springframework.http.HttpStatus.BAD_REQUEST,"Enter a question");
        var previous=personal?history(owner,question.topic(),3).stream()
            .map(entry->new Turn(entry.question(),entry.answer())).toList():java.util.List.<Turn>of();
        var context=new Context(goal.goal(),dashboard.goalAdjustmentKcal(),report.workoutMinutes(),report.workoutDays(),previous);
        String response=analysis.explain(principal,question.topic(),dashboard,text,context);
        if(personal) {
            try {
                db.sql("INSERT INTO assistant_history(owner,mode,log_date,question,answer) VALUES (:owner,:mode,:date,:question,:answer)")
                    .param("owner",owner).param("mode",question.topic().name()).param("date",question.date())
                    .param("question",text).param("answer",response).update();
            } catch (org.springframework.dao.DataAccessException failure) {
                sentinel.assistantWriteFailed();
                throw failure;
            }
        }
        return new Answer(response);
    }

    @GetMapping("/history")
    java.util.List<Entry> history(Principal principal,@RequestParam Topic mode) {
        if(mode!=Topic.NUTRITION && mode!=Topic.FITNESS) throw new org.springframework.web.server.ResponseStatusException(org.springframework.http.HttpStatus.BAD_REQUEST);
        return history(principal.getName(),mode,50);
    }

    private java.util.List<Entry> history(String owner,Topic mode,int limit) {
        return db.sql("""
            SELECT id,log_date,question,answer,created_at FROM assistant_history
            WHERE owner=:owner AND mode=:mode ORDER BY created_at DESC,id DESC LIMIT :limit
            """).param("owner",owner).param("mode",mode.name()).param("limit",limit).query(Entry.class).list().reversed();
    }
    record Entry(java.util.UUID id,LocalDate logDate,String question,String answer,java.time.OffsetDateTime createdAt) {}
    record Turn(String question,String answer) {}

    enum Topic {
        INTAKE, MACROS, ENERGY, HISTORY, NUTRITION, FITNESS
    }

    record Question(@NotNull LocalDate date, @NotNull Topic topic, @jakarta.validation.constraints.Size(max=500) String question) {}
    record Context(String goal,int goalAdjustmentKcal,long workoutMinutes,java.util.List<AnalyticsController.WorkoutDay> workoutDays,java.util.List<Turn> history) {}
    record Answer(String answer) {}
}
