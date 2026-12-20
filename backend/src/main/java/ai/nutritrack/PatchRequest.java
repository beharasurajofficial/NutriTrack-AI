package ai.nutritrack;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import jakarta.validation.Validator;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

@Component
class PatchRequest {
    private final ObjectMapper mapper;
    private final Validator validator;

    PatchRequest(ObjectMapper mapper, Validator validator) {
        this.mapper = mapper;
        this.validator = validator;
    }

    <T> T merge(T existing, JsonNode changes, Class<T> type, Set<String> allowed) {
        if (changes == null || !changes.isObject())
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Expected a JSON object");
        ObjectNode merged = mapper.valueToTree(existing);
        changes.properties().forEach(field -> {
            if (!allowed.contains(field.getKey()))
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unsupported patch field");
            merged.set(field.getKey(), field.getValue());
        });
        try {
            T result=mapper.treeToValue(merged,type);
            if (!validator.validate(result).isEmpty())
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid patch values");
            return result;
        } catch (JsonProcessingException invalid) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Invalid patch values");
        }
    }
}
