package ai.nutritrack;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.math.BigDecimal;
import java.security.Principal;
import java.util.List;
import java.util.concurrent.Semaphore;
import java.util.function.Supplier;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/analyses")
class AnalysisController {
    private final InferenceClient inference;
    private final AiQuota quota;
    private final Semaphore inFlight = new Semaphore(1);

    AnalysisController(InferenceClient inference, AiQuota quota) {
        this.inference = inference;
        this.quota = quota;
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
        quota.reserve(owner);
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
