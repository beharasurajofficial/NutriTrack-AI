package ai.nutritrack;

import java.io.IOException;
import java.math.BigDecimal;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.Set;
import java.util.List;
import java.util.UUID;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

@Component
class InferenceClient {
    private static final Logger logger = LoggerFactory.getLogger(InferenceClient.class);
    private static final BigDecimal MAX_KCAL = new BigDecimal("99999.99");
    private static final Set<String> SOURCES = Set.of("mock", "bedrock");
    private final RestClient client;
    private final FoodCatalogController catalog;

    InferenceClient(RestClient.Builder builder, @Value("${pilot.ai.base-url}") String baseUrl, FoodCatalogController catalog) {
        this.catalog = catalog;
        var transport = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(2)).build();
        var factory = new JdkClientHttpRequestFactory(transport);
        factory.setReadTimeout(Duration.ofSeconds(45));
        client = builder.baseUrl(baseUrl).requestFactory(factory).build();
    }

    AnalysisController.Draft analyze(String description, MultipartFile photo) {
        try {
            return analyzeBytes(description, photo == null ? null : photo.getBytes());
        } catch (IOException exception) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Photo could not be read");
        }
    }

    byte[] normalize(byte[] photo) {
        var multipart = new LinkedMultiValueMap<String, Object>();
        multipart.add("photo", new ByteArrayResource(photo) {
            @Override
            public String getFilename() { return "meal-photo"; }
        });
        return exchange(UUID.randomUUID().toString(), () -> client.post().uri("/v1/vision/normalize")
            .contentType(MediaType.MULTIPART_FORM_DATA).body(multipart).retrieve().body(byte[].class));
    }

    AnalysisController.Draft analyzeBytes(String description, byte[] photo) {
        var multipart = new LinkedMultiValueMap<String, Object>();
        multipart.add("description", description);
        if (photo != null && photo.length > 0) {
            multipart.add("photo", new ByteArrayResource(photo) {
                @Override
                public String getFilename() { return "meal-photo"; }
            });
        }
        String requestId = UUID.randomUUID().toString();
        var draft = exchange(requestId, () -> client.post().uri("/v1/vision/analyze")
            .header("X-Request-ID", requestId)
            .contentType(MediaType.MULTIPART_FORM_DATA).body(multipart)
            .retrieve().body(AnalysisController.Draft.class));
        if (draft == null || draft.name() == null || draft.name().isBlank() || draft.name().length() > 120
                || draft.notes() == null || draft.notes().length() > 300
                || draft.source() == null || !SOURCES.contains(draft.source())) {
            throw unavailable();
        }
        BigDecimal kcal = draft.kcal();
        if (!validQuantity(kcal) || !validQuantity(draft.proteinG()) || !validQuantity(draft.carbsG())
                || !validQuantity(draft.fatG()) || !validQuantity(draft.gramsMin()) || !validQuantity(draft.gramsMax())
                || (draft.gramsMin() != null && draft.gramsMax() != null
                    && draft.gramsMin().compareTo(draft.gramsMax()) > 0)
                || (draft.ingredients() != null && (draft.ingredients().size() > 12
                    || draft.ingredients().stream().anyMatch(item -> item == null || item.length() > 80)))
                || (draft.cookingMethod() != null && draft.cookingMethod().length() > 120)) {
            logger.warn("AI service returned invalid draft: request_id={}", requestId);
            throw unavailable();
        }
        if (draft.modelId() != null && draft.modelId().length() > 140 || draft.promptVersion() != null && draft.promptVersion().length() > 40) throw unavailable();
        return "bedrock".equals(draft.source()) ? draft.withCatalog(catalog.exactMatch(draft.name())) : draft;
    }

    private static boolean validQuantity(BigDecimal value) {
        return value == null || (value.signum() >= 0 && value.stripTrailingZeros().scale() <= 2
            && value.compareTo(MAX_KCAL) <= 0);
    }

    String explain(AssistantController.Topic topic, NutritionController.Dashboard summary, String question, AssistantController.Context context) {
        String requestId = UUID.randomUUID().toString();
        var reply = exchange(requestId, () -> client.post().uri("/v1/assistant").header("X-Request-ID", requestId)
            .contentType(MediaType.APPLICATION_JSON)
            .body(new AssistantRequest(topic, AssistantSummary.from(summary),question,context)).retrieve().body(AssistantController.Answer.class));
        if (reply == null || reply.answer() == null || reply.answer().isBlank() || reply.answer().length() > 2400) {
            throw unavailable();
        }
        return reply.answer();
    }

    private static <T> T exchange(String requestId, Supplier<T> request) {
        try {
            return request.get();
        } catch (RestClientResponseException exception) {
            if (exception.getStatusCode().is5xxServerError()) {
                logger.warn("Private AI service returned HTTP {} request_id={}", exception.getStatusCode().value(), requestId);
            }
            throw switch (exception.getStatusCode().value()) {
                case 400, 422 -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid meal input");
                case 413 -> new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "Photo is larger than 8 MB");
                case 429 -> new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "AI service busy");
                default -> unavailable();
            };
        } catch (RestClientException exception) {
            logger.warn("Private AI request failed: {} request_id={}", exception.getMostSpecificCause().getClass().getSimpleName(), requestId);
            throw unavailable();
        }
    }

    private static ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "AI service unavailable");
    }

    record AssistantRequest(AssistantController.Topic topic, AssistantSummary summary, String question, AssistantController.Context context) {}

    // Send only the established nutrition summary contract to the private AI service.
    record AssistantSummary(NutritionController.DayTotal day, Integer calorieTarget, BigDecimal remainingKcal,
        BigDecimal expenditureKcal, BigDecimal balanceKcal, Integer proteinTargetG, BigDecimal carbsTargetG,
        Integer fatTargetG, List<NutritionController.DayTotal> history, BigDecimal expenditureSensitivityLowKcal,
        BigDecimal expenditureSensitivityHighKcal) {
        static AssistantSummary from(NutritionController.Dashboard dashboard) {
            return new AssistantSummary(dashboard.day(),dashboard.calorieTarget(),dashboard.remainingKcal(),
                dashboard.expenditureKcal(),dashboard.balanceKcal(),dashboard.proteinTargetG(),dashboard.carbsTargetG(),
                dashboard.fatTargetG(),dashboard.history(),dashboard.expenditureSensitivityLowKcal(),
                dashboard.expenditureSensitivityHighKcal());
        }
    }
}
