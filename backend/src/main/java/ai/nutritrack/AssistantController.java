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

    AssistantController(AnalysisController analysis, NutritionController nutrition) {
        this.analysis = analysis;
        this.nutrition = nutrition;
    }

    @PostMapping
    Answer answer(Principal principal, @Valid @RequestBody Question question) {
        return new Answer(analysis.explain(principal, question.topic().label, nutrition.dashboard(principal, question.date())));
    }

    enum Topic {
        INTAKE("Explain the selected day's energy intake and the user's recorded target."),
        MACROS("Summarize the selected day's recorded macros and identify partial data."),
        ENERGY("Explain the selected day's balance based on logged intake and estimated expenditure."),
        HISTORY("Describe the seven-day calorie logging pattern, without inferring values for missing dates.");

        private final String label;

        Topic(String label) {
            this.label = label;
        }
    }

    record Question(@NotNull LocalDate date, @NotNull Topic topic) {}
    record Answer(String answer) {}
}
