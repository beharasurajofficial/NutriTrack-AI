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
        return new Answer(analysis.explain(principal, question.topic(), nutrition.dashboard(principal, question.date())));
    }

    enum Topic {
        INTAKE, MACROS, ENERGY, HISTORY
    }

    record Question(@NotNull LocalDate date, @NotNull Topic topic) {}
    record Answer(String answer) {}
}
