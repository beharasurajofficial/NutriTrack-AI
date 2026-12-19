package ai.nutritrack;

import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/foods/catalog")
class FoodCatalogController {
    private final JdbcClient db;
    private final RestClient client;
    private final String key;
    private final AtomicLong lastRequest = new AtomicLong();

    FoodCatalogController(JdbcClient db, RestClient.Builder builder, @Value("${pilot.usda-api-key:}") String key) {
        this.db = db;
        this.key = key.strip();
        var transport = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
        var factory = new JdkClientHttpRequestFactory(transport);
        factory.setReadTimeout(Duration.ofSeconds(6));
        this.client = builder.baseUrl("https://api.nal.usda.gov").requestFactory(factory).build();
    }

    Food exactMatch(String name) {
        List<Food> matches = db.sql("""
            SELECT fdc_id, name, preparation, kcal_per100, protein_per100, carbs_per100, fat_per100, source_revision
            FROM food_catalog WHERE lower(name)=lower(:name)
                OR lower(:name)=ANY(regexp_split_to_array(lower(search_terms),' +'))
            LIMIT 2
            """).param("name",name.strip()).query(Food.class).list();
        return matches.size()==1 && matches.getFirst().kcalPer100()!=null ? matches.getFirst() : null;
    }

    @GetMapping
    SearchResult search(@RequestParam(defaultValue = "") String q, @RequestParam(defaultValue = "false") boolean live) {
        String query = q.strip();
        if (query.length() > 80 || (live && query.length() < 2)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        if (!live) {
            var foods = db.sql("""
                SELECT fdc_id, name, preparation, kcal_per100, protein_per100, carbs_per100, fat_per100, source_revision
                FROM food_catalog WHERE position(lower(:query) in lower(name || ' ' || search_terms)) > 0
                ORDER BY name LIMIT 20
                """).param("query", query).query(Food.class).list();
            return new SearchResult(foods, !key.isEmpty());
        }
        if (key.isEmpty()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Live USDA search is not configured");
        long now = System.currentTimeMillis(), previous = lastRequest.get();
        if (now - previous < 3000 || !lastRequest.compareAndSet(previous, now)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
        }
        try {
            JsonNode response = client.post().uri("/fdc/v1/foods/search?api_key={key}", key)
                .body(Map.of("query", query, "pageSize", 12, "dataType", List.of("SR Legacy", "Survey (FNDDS)")))
                .retrieve().body(JsonNode.class);
            List<Food> foods = new ArrayList<>();
            if (response != null) for (JsonNode food : response.path("foods")) {
                String name = food.path("description").asText("").strip();
                long id = food.path("fdcId").asLong();
                if (name.isBlank() || id <= 0) continue;
                JsonNode nutrients = food.path("foodNutrients");
                foods.add(new Food(id, name, "Verify preparation in USDA description",
                    nutrient(nutrients, 1008, 1000), nutrient(nutrients, 1003, 100),
                    nutrient(nutrients, 1005, 100), nutrient(nutrients, 1004, 100), "USDA " + food.path("dataType").asText()));
            }
            return new SearchResult(foods, true);
        } catch (RestClientException exception) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "USDA search unavailable");
        }
    }

    private static BigDecimal nutrient(JsonNode nutrients, int id, int max) {
        for (JsonNode item : nutrients) {
            if (item.path("nutrientId").asInt() == id && item.path("value").isNumber()) {
                BigDecimal value = item.path("value").decimalValue();
                return value.signum() >= 0 && value.compareTo(BigDecimal.valueOf(max)) <= 0 ? value : null;
            }
        }
        return null;
    }

    record SearchResult(List<Food> foods, boolean liveAvailable) {}
    record Food(long fdcId, String name, String preparation, BigDecimal kcalPer100,
                BigDecimal proteinPer100, BigDecimal carbsPer100, BigDecimal fatPer100, String sourceRevision) {}
}
