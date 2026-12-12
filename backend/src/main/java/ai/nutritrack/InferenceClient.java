package ai.nutritrack;

import java.io.IOException;
import java.math.BigDecimal;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.Set;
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

    InferenceClient(RestClient.Builder builder, @Value("${pilot.ai.base-url}") String baseUrl) {
        var transport = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(2)).build();
        var factory = new JdkClientHttpRequestFactory(transport);
        factory.setReadTimeout(Duration.ofSeconds(28));
        client = builder.baseUrl(baseUrl).requestFactory(factory).build();
    }

    AnalysisController.Draft analyze(String description, MultipartFile photo) {
        var multipart = new LinkedMultiValueMap<String, Object>();
        multipart.add("description", description);
        if (photo != null) {
            try {
                multipart.add("photo", new ByteArrayResource(photo.getBytes()) {
                    @Override
                    public String getFilename() {
                        return "meal-photo";
                    }
                });
            } catch (IOException exception) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Photo could not be read");
            }
        }
        var draft = exchange(() -> client.post().uri("/v1/vision/analyze")
            .contentType(MediaType.MULTIPART_FORM_DATA).body(multipart)
            .retrieve().body(AnalysisController.Draft.class));
        if (draft == null || draft.name() == null || draft.name().isBlank() || draft.name().length() > 120
                || draft.notes() == null || draft.notes().length() > 300
                || draft.source() == null || !SOURCES.contains(draft.source())) {
            throw unavailable();
        }
        BigDecimal kcal = draft.kcal();
        if (kcal != null && (kcal.signum() < 0 || kcal.scale() > 2 || kcal.compareTo(MAX_KCAL) > 0)) {
            throw unavailable();
        }
        return draft;
    }

    String explain(AssistantController.Topic topic, NutritionController.Dashboard summary) {
        var reply = exchange(() -> client.post().uri("/v1/assistant").contentType(MediaType.APPLICATION_JSON)
            .body(new AssistantRequest(topic, summary)).retrieve().body(AssistantController.Answer.class));
        if (reply == null || reply.answer() == null || reply.answer().isBlank() || reply.answer().length() > 2400) {
            throw unavailable();
        }
        return reply.answer();
    }

    private static <T> T exchange(Supplier<T> request) {
        try {
            return request.get();
        } catch (RestClientResponseException exception) {
            if (exception.getStatusCode().is5xxServerError()) {
                logger.warn("Private AI service returned HTTP {}", exception.getStatusCode().value());
            }
            throw switch (exception.getStatusCode().value()) {
                case 400, 422 -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid meal input");
                case 413 -> new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "Photo is larger than 8 MB");
                case 429 -> new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "AI service busy");
                default -> unavailable();
            };
        } catch (RestClientException exception) {
            logger.warn("Private AI request failed: {}", exception.getMostSpecificCause().getClass().getSimpleName());
            throw unavailable();
        }
    }

    private static ResponseStatusException unavailable() {
        return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "AI service unavailable");
    }

    record AssistantRequest(AssistantController.Topic topic, NutritionController.Dashboard summary) {}
}
