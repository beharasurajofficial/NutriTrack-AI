package ai.nutritrack;

import java.security.Principal;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
class SentinelController {
    private final Sentinel sentinel;
    private final JdbcClient db;
    private final String operator;
    SentinelController(Sentinel sentinel, JdbcClient db,@Value("${PILOT_USERNAME}") String operator) {
        this.sentinel=sentinel;this.db=db;this.operator=operator;
    }

    @GetMapping("/api/v1/health")
    ResponseEntity<Map<String,String>> health() {
        boolean healthy=sentinel.healthy();
        return ResponseEntity.status(healthy?HttpStatus.OK:HttpStatus.SERVICE_UNAVAILABLE)
            .body(Map.of("status",healthy?"ok":"unavailable"));
    }

    @GetMapping("/api/v1/sentinel/incidents")
    List<Map<String,Object>> incidents(Principal principal) {
        if(!operator.equals(principal.getName())) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        return db.sql("""
            SELECT id,code,opened_at,last_seen_at,affected_count,resolved_at,alert_sent_at,attempts,diagnosis
            FROM sentinel_incidents ORDER BY opened_at DESC LIMIT 100
            """).query().listOfRows();
    }
}
