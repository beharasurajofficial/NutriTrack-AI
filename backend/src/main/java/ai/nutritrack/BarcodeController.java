package ai.nutritrack;

import com.fasterxml.jackson.databind.JsonNode;
import java.math.BigDecimal;
import java.net.http.HttpClient;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/foods/barcodes")
class BarcodeController {
    private final AtomicLong lastRequest = new AtomicLong();
    private final RestClient catalog;

    BarcodeController(RestClient.Builder builder) {
        var transport = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
        var factory = new JdkClientHttpRequestFactory(transport);
        factory.setReadTimeout(Duration.ofSeconds(4));
        catalog = builder.baseUrl("https://world.openfoodfacts.org")
            .defaultHeader("User-Agent", "NutriTrackAI/1.0 (https://github.com/beharasurajofficial/NutriTrack-AI)")
            .requestFactory(factory).build();
    }

    @GetMapping("/{code}")
    Product find(@PathVariable String code) {
        if (!validGtin(code)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid barcode");
        }
        long now = System.currentTimeMillis();
        long previous = lastRequest.get();
        if (now - previous < 5000 || !lastRequest.compareAndSet(previous, now)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS);
        }
        try {
            JsonNode result = catalog.get()
                .uri("/api/v2/product/{code}?fields=product_name,nutriments", code)
                .retrieve().body(JsonNode.class);
            if (result == null || result.path("status").asInt() != 1) {
                throw notFound();
            }
            JsonNode product = result.path("product");
            String name = product.path("product_name").asText("").strip();
            if (name.isEmpty()) {
                throw notFound();
            }
            int end = Math.min(name.length(), 120);
            if (Character.isHighSurrogate(name.charAt(end - 1))) {
                end--;
            }
            var nutrients = product.path("nutriments");
            return new Product(name.substring(0, end),
                nutrient(nutrients, "energy-kcal_100g", 1000),
                nutrient(nutrients, "proteins_100g", 100),
                nutrient(nutrients, "carbohydrates_100g", 100),
                nutrient(nutrients, "fat_100g", 100));
        } catch (HttpClientErrorException.NotFound exception) {
            throw notFound();
        } catch (RestClientException exception) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Food catalog unavailable");
        }
    }

    private static BigDecimal nutrient(JsonNode nutrients, String key, int maximum) {
        JsonNode node = nutrients.path(key);
        if (!node.isNumber()) {
            return null;
        }
        double amount = node.asDouble();
        return Double.isFinite(amount) && amount >= 0 && amount <= maximum ? node.decimalValue() : null;
    }

    private static boolean validGtin(String code) {
        if (!code.matches("(?:[0-9]{8}|[0-9]{12,14})")) {
            return false;
        }
        int sum = 0;
        int multiplier = 1;
        for (int position = code.length() - 1; position >= 0; position--) {
            sum += (code.charAt(position) - '0') * multiplier;
            multiplier = 4 - multiplier;
        }
        return sum % 10 == 0;
    }

    private static ResponseStatusException notFound() {
        return new ResponseStatusException(HttpStatus.NOT_FOUND, "Product not found");
    }

    record Product(String name, BigDecimal kcalPer100, BigDecimal proteinPer100,
                   BigDecimal carbsPer100, BigDecimal fatPer100) {}
}
