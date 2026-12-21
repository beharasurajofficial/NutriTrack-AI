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
    private final org.springframework.jdbc.core.simple.JdbcClient db;

    AssistantController(AnalysisController analysis, NutritionController nutrition, AnalyticsController analytics, org.springframework.jdbc.core.simple.JdbcClient db) {
        this.analysis = analysis;
        this.nutrition = nutrition;
        this.analytics=analytics;this.db=db;
    }

    @PostMapping
    Answer answer(Principal principal, @Valid @RequestBody Question question) {
        var dashboard=nutrition.dashboard(principal,question.date());
        var report=analytics.report(principal,question.date().minusDays(6),question.date());
        var goal=WellnessGoalController.get(db,principal.getName());
        var context=new Context(goal.goal(),dashboard.goalAdjustmentKcal(),report.workoutMinutes(),report.workoutDays());
        return new Answer(analysis.explain(principal, question.topic(), dashboard, question.question(), context));
    }

    enum Topic {
        INTAKE, MACROS, ENERGY, HISTORY, NUTRITION, FITNESS
    }

    record Question(@NotNull LocalDate date, @NotNull Topic topic, @jakarta.validation.constraints.Size(max=500) String question) {}
    record Context(String goal,int goalAdjustmentKcal,long workoutMinutes,java.util.List<AnalyticsController.WorkoutDay> workoutDays) {}
    record Answer(String answer) {}
}
