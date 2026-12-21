package ai.nutritrack;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.math.BigDecimal;
import java.security.Principal;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.Semaphore;
import java.util.function.Supplier;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/analyses")
class AnalysisController {
    private final JdbcClient database;
    private final InferenceClient inference;
    private final int dailyLimit;
    private final Semaphore inFlight = new Semaphore(1);

    AnalysisController(JdbcClient database, InferenceClient inference,
                       @Value("${pilot.analysis-daily-limit}") int dailyLimit) {
        this.database = database;
        this.inference = inference;
        this.dailyLimit = Math.max(0, dailyLimit);
    }

    @PostMapping(params = "!async", consumes = "multipart/form-data")
    Draft analyze(Principal principal, @RequestParam(defaultValue = "") String description,
                  @RequestParam(required = false) MultipartFile photo) {
        String text = description.strip();
        boolean hasPhoto = photo != null && !photo.isEmpty();
        if (text.length() > 500 || (text.isEmpty() && !hasPhoto)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Provide a description or photo");
        }
        return guarded(principal, () -> inference.analyze(text, hasPhoto ? photo : null));
    }

    String explain(Principal principal, AssistantController.Topic topic, NutritionController.Dashboard summary, String question, AssistantController.Context context) {
        return guarded(principal, () -> inference.explain(topic, summary,question,context));
    }

    private <T> T guarded(Principal principal, Supplier<T> operation) {
        if (!inFlight.tryAcquire()) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "An analysis is in progress");
        }
        try {
            reserveAttempt(principal.getName());
            return operation.get();
        } finally {
            inFlight.release();
        }
    }

    void reserveAttempt(String owner) {
        if (dailyLimit == 0 || database.sql("""
            INSERT INTO analysis_usage (owner, utc_day, attempts) VALUES (:owner, :day, 1)
            ON CONFLICT (owner, utc_day) DO UPDATE SET attempts = analysis_usage.attempts + 1
            WHERE analysis_usage.attempts < :limit
            """).param("owner", owner).param("day", LocalDate.now(ZoneOffset.UTC))
            .param("limit", dailyLimit).update() == 0) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "Daily AI quota reached");
        }
    }

    record Draft(String name, BigDecimal kcal, String notes, String source,
                 @JsonInclude(JsonInclude.Include.NON_NULL) BigDecimal proteinG,
                 @JsonInclude(JsonInclude.Include.NON_NULL) BigDecimal carbsG,
                 @JsonInclude(JsonInclude.Include.NON_NULL) BigDecimal fatG,
                 @JsonInclude(JsonInclude.Include.NON_NULL) BigDecimal gramsMin,
                 @JsonInclude(JsonInclude.Include.NON_NULL) BigDecimal gramsMax,
                 @JsonInclude(JsonInclude.Include.NON_NULL) List<String> ingredients,
                 @JsonInclude(JsonInclude.Include.NON_NULL) String cookingMethod,
                 @JsonInclude(JsonInclude.Include.NON_NULL) String modelId,
                 @JsonInclude(JsonInclude.Include.NON_NULL) String promptVersion,
                 @JsonInclude(JsonInclude.Include.NON_NULL) FoodCatalogController.Food catalogMatch) {
        Draft withCatalog(FoodCatalogController.Food match) {
            return new Draft(name,kcal,notes,source,proteinG,carbsG,fatG,gramsMin,gramsMax,ingredients,
                cookingMethod,modelId,promptVersion,match);
        }
        Draft(String name, BigDecimal kcal, String notes, String source) {
            this(name, kcal, notes, source, null, null, null, null, null, null, null, null, null, null);
        }
    }
}
